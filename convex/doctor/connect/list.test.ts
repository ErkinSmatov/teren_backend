import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { anyApi } from "convex/server";
import type { Id } from "../../_generated/dataModel";
import { makeTest } from "../../test.setup";
import { asSession, seedAppUser, seedDoctorAccount } from "../../test.fixtures";
import { PENDING_EXPIRY_MS } from "@/lib/observers/linkStatus";

const api = anyApi.doctor.connect;
type T = ReturnType<typeof makeTest>;
type Sess = ReturnType<typeof asSession>;
type Any = Record<string, unknown>;
type Conn = { status: string; createdAt: number };
const conns = (r: Any): Conn[] => r.connections as Conn[];
const m = async (as: Sess, ref: unknown, args: Any): Promise<Any> =>
  (await as.mutation(ref as never, args as never)) as unknown as Any;
const q = async (as: Sess, ref: unknown, args: Any): Promise<Any> =>
  (await as.query(ref as never, args as never)) as unknown as Any;

const NOW = Date.UTC(2026, 5, 10, 12, 0, 0);
const DAY = 24 * 60 * 60 * 1000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

async function setup() {
  const t = makeTest();
  const d = await seedDoctorAccount(t, {
    email: "d@x.kz",
    twoFactor: "valid",
    withClinic: true,
  });
  return { t, d, as: asSession(t, d.userId, d.sessionId) };
}

type Row = {
  doctorUserId: Id<"users">;
  status: "awaiting_code" | "awaiting_install" | "awaiting_patient" | "expired";
  phone?: string;
  phoneMasked?: string;
  createdAt?: number;
  linkId?: Id<"observerLinks">;
};
async function seedRow(t: T, r: Row) {
  return await t.run(async (ctx) =>
    ctx.db.insert("phoneConnections", {
      doctorUserId: r.doctorUserId,
      phone: r.phone ?? "+77011234567",
      phoneMasked: r.phoneMasked ?? "+7 *** ***-45-67",
      status: r.status,
      sendState: "sent",
      attempts: 0,
      createdAt: r.createdAt ?? NOW,
      expiresAt: NOW + 30 * DAY,
      ...(r.linkId ? { linkId: r.linkId } : {}),
    }),
  );
}
async function seedLink(
  t: T,
  observerId: Id<"users">,
  status: "pending" | "active" | "declined" | "revoked" | "expired",
  requestedAt = NOW,
) {
  return await t.run(async (ctx) => {
    const patientId = await ctx.db.insert("users", {});
    const linkId = await ctx.db.insert("observerLinks", {
      observerId,
      patientId,
      status,
      requestedAt,
    });
    return { linkId, patientId };
  });
}
const list = (as: Sess) => q(as, api.listPending.default, {});

describe("listPending", () => {
  test("показывает awaiting_install, awaiting_patient, expired; awaiting_code скрыт", async () => {
    const { t, d, as } = await setup();
    const { linkId } = await seedLink(t, d.userId, "pending");
    await seedRow(t, { doctorUserId: d.userId, status: "awaiting_code", createdAt: NOW - 1 });
    await seedRow(t, { doctorUserId: d.userId, status: "awaiting_install", createdAt: NOW - 2 });
    await seedRow(t, { doctorUserId: d.userId, status: "awaiting_patient", linkId, createdAt: NOW - 3 });
    await seedRow(t, { doctorUserId: d.userId, status: "expired", createdAt: NOW - 4 });
    const r = await list(as);
    expect(r.ok).toBe(true);
    expect(r.truncated).toBe(false);
    expect(conns(r).map((c) => c.status)).toEqual([
      "awaiting_install",
      "awaiting_patient",
      "expired",
    ]);
  });

  test("awaiting_patient: просроченная и expired связь -> expired; active/declined/revoked/удалённая скрыты", async () => {
    const { t, d, as } = await setup();
    const stale = await seedLink(t, d.userId, "pending", NOW - PENDING_EXPIRY_MS - 1);
    const exp = await seedLink(t, d.userId, "expired");
    const act = await seedLink(t, d.userId, "active");
    const dec = await seedLink(t, d.userId, "declined");
    const rev = await seedLink(t, d.userId, "revoked");
    const gone = await seedLink(t, d.userId, "pending");
    await t.run(async (ctx) => ctx.db.delete(gone.linkId));
    for (const [i, l] of [stale, exp, act, dec, rev, gone].entries()) {
      await seedRow(t, {
        doctorUserId: d.userId,
        status: "awaiting_patient",
        linkId: l.linkId,
        createdAt: NOW - i,
      });
    }
    const r = await list(as);
    expect(conns(r).map((c) => c.status)).toEqual(["expired", "expired"]);
  });

  test("в ответе нет E.164, phone, codeHash, linkId", async () => {
    const { t, d, as } = await setup();
    const { linkId } = await seedLink(t, d.userId, "pending");
    await seedRow(t, { doctorUserId: d.userId, status: "awaiting_install", phone: "+77011234567" });
    await seedRow(t, { doctorUserId: d.userId, status: "awaiting_patient", linkId, phone: "+77019998877" });
    const json = JSON.stringify(await list(as));
    expect(json).not.toMatch(/\+7\d{10}/);
    expect(json).not.toContain('"phone"');
    expect(json).not.toContain("codeHash");
    expect(json).not.toContain("linkId");
    expect(json).toContain("phoneMasked");
  });

  test("чужие строки не возвращаются; pending-врач -> not_verified", async () => {
    const { t, d, as } = await setup();
    const other = await seedDoctorAccount(t, { email: "o@x.kz", twoFactor: "valid", withClinic: true });
    await seedRow(t, { doctorUserId: other.userId, status: "awaiting_install" });
    await seedRow(t, { doctorUserId: d.userId, status: "awaiting_install" });
    expect(conns(await list(as))).toHaveLength(1);
    const pending = await seedDoctorAccount(t, {
      email: "p@x.kz",
      doctorStatus: "pending",
      twoFactor: "valid",
      withClinic: true,
    });
    expect(await list(asSession(t, pending.userId, pending.sessionId))).toEqual({
      ok: false,
      code: "not_verified",
    });
  });

  test("сортировка по createdAt по убыванию, максимум 200, truncated", async () => {
    const { t, d, as } = await setup();
    await t.run(async (ctx) => {
      for (let i = 0; i < 201; i++) {
        await ctx.db.insert("phoneConnections", {
          doctorUserId: d.userId,
          phone: "+77011234567",
          phoneMasked: "+7 *** ***-45-67",
          status: "awaiting_install",
          sendState: "sent",
          attempts: 0,
          createdAt: NOW + i,
          expiresAt: NOW + DAY,
        });
      }
    });
    const r = await list(as);
    expect(conns(r)).toHaveLength(200);
    expect(r.truncated).toBe(true);
    const times = conns(r).map((c) => c.createdAt);
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });
});

describe("cancel", () => {
  const audits = (t: T) =>
    t.run(async (ctx) => await ctx.db.query("auditEvents").collect());

  test("awaiting_install: строка удалена, аудит без номера", async () => {
    const { t, d, as } = await setup();
    const id = await seedRow(t, { doctorUserId: d.userId, status: "awaiting_install" });
    expect(await m(as, api.cancel.default, { connectionId: id })).toEqual({ ok: true });
    expect(await t.run(async (ctx) => ctx.db.get(id))).toBeNull();
    const ev = (await audits(t)).filter((a) => a.event === "connect_cancelled");
    expect(ev).toHaveLength(1);
    expect(ev[0].targetUserId).toBeUndefined();
    expect(JSON.stringify(ev[0])).not.toMatch(/\+7\d{10}/);
  });

  test("awaiting_patient: связь revoked, строка удалена, аудит с пациентом", async () => {
    const { t, d, as } = await setup();
    const { linkId, patientId } = await seedLink(t, d.userId, "pending");
    const id = await seedRow(t, { doctorUserId: d.userId, status: "awaiting_patient", linkId });
    expect(await m(as, api.cancel.default, { connectionId: id })).toEqual({ ok: true });
    const link = await t.run(async (ctx) => ctx.db.get(linkId));
    expect(link).toMatchObject({ status: "revoked", endedBy: "observer", respondedAt: NOW });
    expect(await t.run(async (ctx) => ctx.db.get(id))).toBeNull();
    const ev = (await audits(t)).filter((a) => a.event === "connect_cancelled");
    expect(ev[0]).toMatchObject({ actorUserId: d.userId, targetUserId: patientId });
  });

  test("чужая строка: not_found, строка и связь не изменены; повтор -> not_found", async () => {
    const { t, d, as } = await setup();
    const other = await seedDoctorAccount(t, { email: "o@x.kz", twoFactor: "valid", withClinic: true });
    const { linkId } = await seedLink(t, other.userId, "pending");
    const id = await seedRow(t, { doctorUserId: other.userId, status: "awaiting_patient", linkId });
    expect(await m(as, api.cancel.default, { connectionId: id })).toEqual({
      ok: false,
      code: "not_found",
    });
    expect(await t.run(async (ctx) => ctx.db.get(id))).not.toBeNull();
    expect((await t.run(async (ctx) => ctx.db.get(linkId)))?.status).toBe("pending");

    const own = await seedRow(t, { doctorUserId: d.userId, status: "awaiting_install" });
    await m(as, api.cancel.default, { connectionId: own });
    expect(await m(as, api.cancel.default, { connectionId: own })).toEqual({
      ok: false,
      code: "not_found",
    });
  });

  test("шлюз: приложение-пользователь получает отказ", async () => {
    const { t, d } = await setup();
    const id = await seedRow(t, { doctorUserId: d.userId, status: "awaiting_install" });
    const app = await seedAppUser(t);
    const r = await m(asSession(t, app.userId, app.sessionId), api.cancel.default, { connectionId: id });
    expect(r.ok).toBe(false);
    expect(await t.run(async (ctx) => ctx.db.get(id))).not.toBeNull();
  });
});
