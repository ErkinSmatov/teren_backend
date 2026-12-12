import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { anyApi } from "convex/server";
import { makeTest } from "../test.setup";
import { asSession, seedDoctorAccount } from "../test.fixtures";
import type { SeedDoctorOpts } from "../test.fixtures";
import { resolveGate } from "../doctor/gateway";

const api = anyApi.admin;
const doctorApi = anyApi.doctor;
type Sess = ReturnType<typeof asSession>;
type T = ReturnType<typeof makeTest>;
type Any = Record<string, unknown>;
const q = async (as: Sess, ref: unknown, args: Any = {}): Promise<Any> =>
  (await as.query(ref as never, args as never)) as unknown as Any;
const m = async (as: Sess, ref: unknown, args: Any = {}): Promise<Any> =>
  (await as.mutation(ref as never, args as never)) as unknown as Any;

// Полные фейковые таймеры: запланированные письма не выполняются.
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-23T10:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

async function setup() {
  const t = makeTest();
  const admin = await seedDoctorAccount(t, {
    email: "admin@x.kz",
    doctorStatus: null,
    twoFactor: "valid",
    platformAdmin: true,
  });
  const asAdmin = asSession(t, admin.userId, admin.sessionId);
  return { t, admin, asAdmin };
}
async function seedTarget(t: T, opts: Partial<SeedDoctorOpts> = {}) {
  const s = await seedDoctorAccount(t, {
    email: "doc@x.kz",
    doctorStatus: "pending",
    ...opts,
  });
  return { ...s, as: asSession(t, s.userId, s.sessionId) };
}
const audits = (t: T) =>
  t.run(async (ctx) => await ctx.db.query("auditEvents").collect());
const doctorRow = (t: T, id: unknown) =>
  t.run(async (ctx) => await ctx.db.get(id as never));
const scheduled = (t: T) =>
  t.run(async (ctx) => await ctx.db.system.query("_scheduled_functions").collect());

describe("admin", () => {
  test("createPlatformAdmin: идемпотентно, аудит, неизвестный email — ошибка", async () => {
    const t = makeTest();
    const s = await seedDoctorAccount(t, { email: "boss@x.kz", doctorStatus: null });
    const ref = api.createPlatformAdmin.default;
    await t.mutation(ref, { email: " Boss@X.kz " });
    await t.mutation(ref, { email: "boss@x.kz" });
    const rows = await t.run(async (ctx) => await ctx.db.query("platformAdmins").collect());
    expect(rows).toHaveLength(1);
    expect(rows[0].userId).toBe(s.userId);
    const ev = (await audits(t)).filter((e) => e.event === "platform_admin_created");
    expect(ev).toHaveLength(1);
    expect(ev[0].targetUserId).toBe(s.userId);
    await expect(t.mutation(ref, { email: "nobody@x.kz" })).rejects.toThrow("Account not found");
  });

  test("не-админ на listDoctors: not_admin", async () => {
    const t = makeTest();
    const s = await seedDoctorAccount(t, { email: "d@x.kz", twoFactor: "valid" });
    const as = asSession(t, s.userId, s.sessionId);
    expect(await q(as, api.listDoctors.default, { status: "pending" })).toEqual({
      ok: false,
      code: "not_admin",
    });
  });

  test("админ без 2FA: 2fa_required", async () => {
    const t = makeTest();
    const s = await seedDoctorAccount(t, {
      email: "a@x.kz",
      doctorStatus: null,
      platformAdmin: true,
    });
    const as = asSession(t, s.userId, s.sessionId);
    expect(await q(as, api.listDoctors.default, { status: "pending" })).toEqual({
      ok: false,
      code: "2fa_required",
    });
  });

  test("listDoctors: только web и нужный статус, новые сверху, без phone и email", async () => {
    const { t, asAdmin } = await setup();
    const old = await seedTarget(t, { email: "old@x.kz" });
    vi.setSystemTime(new Date("2026-11-23T11:00:00Z"));
    const fresh = await seedTarget(t, { email: "new@x.kz" });
    await seedTarget(t, { email: "ver@x.kz", doctorStatus: "verified" });
    await t.run(async (ctx) => {
      const u = await ctx.db.insert("users", {});
      await ctx.db.insert("doctors", { userId: u, fullName: "Legacy", clinic: "C", status: "pending" });
    });
    const res = await q(asAdmin, api.listDoctors.default, { status: "pending" });
    const list = res.doctors as Any[];
    expect(list.map((d) => d.doctorId)).toEqual([fresh.doctorId, old.doctorId]);
    expect(list[0]).not.toHaveProperty("email");
    expect(list[0]).not.toHaveProperty("phone");
    expect(list[0].clinicName).toBeNull();
  });

  test("getDoctor: totpConfigured и not_found", async () => {
    const { t, asAdmin } = await setup();
    const d = await seedTarget(t);
    const get = async () =>
      (await q(asAdmin, api.getDoctor.default, { doctorId: d.doctorId })) as {
        doctor: { totpConfigured: boolean };
      };
    expect((await get()).doctor.totpConfigured).toBe(false);
    await t.run(async (ctx) => {
      await ctx.db.insert("doctorTotp", {
        userId: d.userId,
        secretCipher: "x",
        iv: "y",
        confirmedAt: Date.now(),
        createdAt: Date.now(),
      });
    });
    expect((await get()).doctor.totpConfigured).toBe(true);
    const legacy = await t.run(async (ctx) => {
      const u = await ctx.db.insert("users", {});
      return await ctx.db.insert("doctors", { userId: u, fullName: "L", clinic: "C", status: "pending" });
    });
    expect(await q(asAdmin, api.getDoctor.default, { doctorId: legacy })).toEqual({
      ok: false,
      code: "not_found",
    });
  });

  test("listClinics: doctorCount", async () => {
    const { t, asAdmin } = await setup();
    await seedTarget(t, { withClinic: true });
    const res = await q(asAdmin, api.listClinics.default);
    expect(res.clinics).toEqual([
      { clinicId: expect.any(String) as unknown, name: "Test Clinic", doctorCount: 1 },
    ]);
  });
});

describe("clinic", () => {
  test("createClinic: создание, дубль без учёта регистра и пробелов, пустое имя", async () => {
    const { t, asAdmin } = await setup();
    const r = await m(asAdmin, api.createClinic.default, { name: "  Клиника  Север " });
    expect(r.ok).toBe(true);
    expect(await m(asAdmin, api.createClinic.default, { name: "клиника север" })).toEqual({
      ok: false,
      code: "duplicate",
    });
    expect(await m(asAdmin, api.createClinic.default, { name: "   " })).toEqual({
      ok: false,
      code: "invalid_input",
    });
    const ev = (await audits(t)).filter((e) => e.event === "clinic_created");
    expect(ev).toHaveLength(1);
    expect(ev[0].meta?.clinicId).toBe(r.clinicId);
  });

  test("linkClinic заменяет клинику; setRole пишет from/to; superuser отклоняется", async () => {
    const { t, asAdmin } = await setup();
    const d = await seedTarget(t);
    const c1 = (await m(asAdmin, api.createClinic.default, { name: "A" })).clinicId;
    const c2 = (await m(asAdmin, api.createClinic.default, { name: "B" })).clinicId;
    await m(asAdmin, api.linkClinic.default, { doctorId: d.doctorId, clinicId: c1 });
    await m(asAdmin, api.linkClinic.default, { doctorId: d.doctorId, clinicId: c2 });
    expect(((await doctorRow(t, d.doctorId)) as Any).clinicId).toBe(c2);
    await m(asAdmin, api.setRole.default, { doctorId: d.doctorId, role: "doctor" });
    await m(asAdmin, api.setRole.default, { doctorId: d.doctorId, role: "owner" });
    await expect(
      m(asAdmin, api.setRole.default, { doctorId: d.doctorId, role: "superuser" })
    ).rejects.toThrow();
    const ev = await audits(t);
    const links = ev.filter((e) => e.event === "clinic_linked");
    expect(links.map((e) => e.meta?.clinicId)).toEqual([c1, c2]);
    expect(links[0].targetUserId).toBe(d.userId);
    const roles = ev.filter((e) => e.event === "role_changed");
    expect(roles[1].meta).toEqual({ fromRole: "doctor", toRole: "owner" });
  });

  test("verifyDoctor: без клиники или роли clinic_required, затем verified и шлюз пропускает", async () => {
    const { t, asAdmin } = await setup();
    const d = await seedTarget(t);
    expect(await m(asAdmin, api.verifyDoctor.default, { doctorId: d.doctorId })).toEqual({
      ok: false,
      code: "clinic_required",
    });
    const c = (await m(asAdmin, api.createClinic.default, { name: "Север" })).clinicId;
    await m(asAdmin, api.linkClinic.default, { doctorId: d.doctorId, clinicId: c });
    expect(await m(asAdmin, api.verifyDoctor.default, { doctorId: d.doctorId })).toEqual({
      ok: false,
      code: "clinic_required",
    });
    await m(asAdmin, api.setRole.default, { doctorId: d.doctorId, role: "doctor" });
    expect(await m(asAdmin, api.verifyDoctor.default, { doctorId: d.doctorId })).toEqual({
      ok: true,
    });
    const row = (await doctorRow(t, d.doctorId)) as Any;
    expect(row.status).toBe("verified");
    expect(row.clinic).toBe("Север");
    expect(row.verifiedBy).not.toBeUndefined();
    const ev = (await audits(t)).filter((e) => e.event === "doctor_verified");
    expect(ev).toHaveLength(1);
    expect(ev[0].meta).toEqual({ fromStatus: "pending", toStatus: "verified" });
    expect(await scheduled(t)).toHaveLength(1);
    // Врач с 2FA проходит шлюз verifiedDoctor.
    await t.run(async (ctx) => {
      await ctx.db.insert("doctorSessions", {
        sessionId: d.sessionId,
        userId: d.userId,
        verifiedAt: Date.now(),
        expiresAt: Date.now() + 1000 * 60 * 60,
      });
    });
    const gate = await d.as.run((ctx) => resolveGate(ctx, "verifiedDoctor"));
    expect(gate.ok).toBe(true);
  });

  test("rejectDoctor отзывает verified: шлюз not_verified", async () => {
    const { t, asAdmin } = await setup();
    const d = await seedTarget(t, {
      doctorStatus: "verified",
      withClinic: true,
      twoFactor: "valid",
    });
    const gate = () => d.as.run((ctx) => resolveGate(ctx, "verifiedDoctor"));
    expect(((await gate()) as Any).ok).toBe(true);
    expect(await m(asAdmin, api.rejectDoctor.default, { doctorId: d.doctorId })).toEqual({
      ok: true,
    });
    expect(await gate()).toEqual({ ok: false, code: "not_verified" });
    const ev = (await audits(t)).filter((e) => e.event === "doctor_rejected");
    expect(ev[0].meta).toEqual({ fromStatus: "verified", toStatus: "rejected" });
    expect(await scheduled(t)).toHaveLength(1);
  });

  test("resetTotp: удаляет TOTP и сессии, стадия needs_totp_setup", async () => {
    const { t, asAdmin } = await setup();
    const d = await seedTarget(t, { twoFactor: "valid" });
    await t.run(async (ctx) => {
      await ctx.db.insert("doctorTotp", {
        userId: d.userId,
        secretCipher: "x",
        iv: "y",
        confirmedAt: Date.now(),
        createdAt: Date.now(),
      });
    });
    expect(await m(asAdmin, api.resetTotp.default, { doctorId: d.doctorId })).toEqual({ ok: true });
    const left = await t.run(async (ctx) => ({
      totp: await ctx.db.query("doctorTotp").collect(),
      sessions: await ctx.db.query("doctorSessions").collect(),
    }));
    expect(left.totp).toHaveLength(0);
    // осталась только сессия админа
    expect(left.sessions.every((s) => s.userId !== d.userId)).toBe(true);
    expect((await audits(t)).filter((e) => e.event === "totp_reset")).toHaveLength(1);
  });

  test("resetTotp (CR-01): открытая сессия отозвана, перенастроить 2FA нельзя", async () => {
    const { t, asAdmin } = await setup();
    const d = await seedTarget(t, { twoFactor: "valid" });
    await t.run(async (ctx) => {
      await ctx.db.insert("authRefreshTokens", {
        sessionId: d.sessionId,
        expirationTime: Date.now() + 100000,
      });
      await ctx.db.insert("doctorTotp", {
        userId: d.userId,
        secretCipher: "x",
        iv: "y",
        confirmedAt: Date.now(),
        createdAt: Date.now(),
      });
    });
    expect(await m(asAdmin, api.resetTotp.default, { doctorId: d.doctorId })).toEqual({ ok: true });
    const left = await t.run(async (ctx) => ({
      sessions: (await ctx.db.query("authSessions").collect()).filter((s) => s.userId === d.userId),
      tokens: (await ctx.db.query("authRefreshTokens").collect()).filter(
        (r) => r.sessionId === d.sessionId
      ),
    }));
    expect(left.sessions).toHaveLength(0);
    expect(left.tokens).toHaveLength(0);
    // Старая сессия больше не проходит гейт authed.
    expect(await q(d.as, doctorApi.auth.getMyStage.default)).toEqual({
      ok: false,
      code: "unauthenticated",
    });
    expect(await m(d.as, doctorApi.auth.beginTotpEnrollment.default)).toMatchObject({ ok: false });
    // Сессия админа не затронута.
    expect((await q(asAdmin, api.listDoctors.default, { status: "pending" })).ok).toBe(true);
  });

  test("verifyDoctor и rejectDoctor (WR-03): повтор без записи, письма и аудита", async () => {
    const { t, asAdmin } = await setup();
    const d = await seedTarget(t, { doctorStatus: "verified", withClinic: true });
    const before = (await doctorRow(t, d.doctorId)) as Any;
    expect(await m(asAdmin, api.verifyDoctor.default, { doctorId: d.doctorId })).toEqual({
      ok: true,
      code: "no_change",
    });
    expect(await doctorRow(t, d.doctorId)).toEqual(before);
    expect((await audits(t)).filter((e) => e.event === "doctor_verified")).toHaveLength(0);
    expect(await scheduled(t)).toHaveLength(0);

    const r = await seedTarget(t, { email: "rej@x.kz", doctorStatus: "rejected" });
    expect(await m(asAdmin, api.rejectDoctor.default, { doctorId: r.doctorId })).toEqual({
      ok: true,
      code: "no_change",
    });
    expect((await audits(t)).filter((e) => e.event === "doctor_rejected")).toHaveLength(0);
    expect(await scheduled(t)).toHaveLength(0);
  });

  test("не-админ на мутациях: not_admin, access_denied, данные не изменены", async () => {
    const t = makeTest();
    const s = await seedDoctorAccount(t, { email: "x@x.kz", twoFactor: "valid" });
    const as = asSession(t, s.userId, s.sessionId);
    const d = await seedTarget(t, { email: "tgt@x.kz" });
    const calls: [unknown, Any][] = [
      [api.createClinic.default, { name: "Z" }],
      [api.verifyDoctor.default, { doctorId: d.doctorId }],
      [api.rejectDoctor.default, { doctorId: d.doctorId }],
      [api.resetTotp.default, { doctorId: d.doctorId }],
      [api.setRole.default, { doctorId: d.doctorId, role: "owner" }],
    ];
    for (const [ref, args] of calls) {
      expect(await m(as, ref, args)).toEqual({ ok: false, code: "not_admin" });
    }
    const denied = (await audits(t)).filter((e) => e.event === "access_denied");
    expect(denied).toHaveLength(calls.length);
    expect(((await doctorRow(t, d.doctorId)) as Any).status).toBe("pending");
    expect(await t.run(async (ctx) => await ctx.db.query("clinics").collect())).toHaveLength(0);
  });
});
