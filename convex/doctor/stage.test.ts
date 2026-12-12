import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { anyApi } from "convex/server";
import { makeTest } from "../test.setup";
import { asSession, seedDoctorAccount } from "../test.fixtures";
import type { SeedDoctorOpts } from "../test.fixtures";

const api = anyApi.doctor;
type Sess = ReturnType<typeof asSession>;
type Any = Record<string, unknown>;
const q = async (as: Sess, ref: unknown, args: Any = {}): Promise<Any> =>
  (await as.query(ref as never, args as never)) as unknown as Any;
const m = async (as: Sess, ref: unknown, args: Any = {}): Promise<Any> =>
  (await as.mutation(ref as never, args as never)) as unknown as Any;

const valid = {
  fullName: "Иванов Иван",
  requestedClinic: "Клиника Север",
  specialty: "Эндокринолог",
  phone: "+7 700 000 00 00",
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-23T10:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

async function setup(opts: Partial<SeedDoctorOpts> = {}) {
  const t = makeTest();
  const s = await seedDoctorAccount(t, { email: "d@x.kz", ...opts });
  return { t, s, as: asSession(t, s.userId, s.sessionId) };
}
const audits = (t: ReturnType<typeof makeTest>) =>
  t.run(async (ctx) => await ctx.db.query("auditEvents").collect());
const confirmTotp = (t: ReturnType<typeof makeTest>, userId: never) =>
  t.run(async (ctx) => {
    await ctx.db.insert("doctorTotp", {
      userId,
      secretCipher: "x",
      iv: "y",
      confirmedAt: Date.now(),
      createdAt: Date.now(),
    });
  });

describe("getMyStage", () => {
  test("без сессии: unauthenticated", async () => {
    const t = makeTest();
    expect(await t.query(api.auth.getMyStage.default as never, {} as never)).toEqual({
      ok: false,
      code: "unauthenticated",
    });
  });

  test("пациентский аккаунт: not_doctor_account", async () => {
    const { as } = await setup({ doctorAccount: false });
    expect(await q(as, api.auth.getMyStage.default)).toEqual({
      ok: false,
      code: "not_doctor_account",
    });
  });

  test("без doctors: needs_profile, после регистрации needs_totp_setup и pending", async () => {
    const { as } = await setup({ doctorStatus: null });
    expect(await q(as, api.auth.getMyStage.default)).toEqual({
      ok: true,
      stage: "needs_profile",
      status: null,
      isPlatformAdmin: false,
    });
    expect(await m(as, api.auth.completeRegistration.default, valid)).toEqual({ ok: true });
    expect(await q(as, api.auth.getMyStage.default)).toEqual({
      ok: true,
      stage: "needs_totp_setup",
      status: "pending",
      isPlatformAdmin: false,
    });
  });

  test("админ без doctors: сразу needs_totp_setup", async () => {
    const { as } = await setup({ doctorStatus: null, platformAdmin: true });
    expect(await q(as, api.auth.getMyStage.default)).toMatchObject({
      stage: "needs_totp_setup",
      isPlatformAdmin: true,
    });
  });

  test("подтверждённый TOTP: needs_totp", async () => {
    const { t, s, as } = await setup({ doctorStatus: "pending" });
    await confirmTotp(t, s.userId as never);
    expect(await q(as, api.auth.getMyStage.default)).toMatchObject({ stage: "needs_totp" });
  });

  test("неподтверждённый TOTP: needs_totp_setup", async () => {
    const { t, s, as } = await setup({ doctorStatus: "pending" });
    await t.run(async (ctx) => {
      await ctx.db.insert("doctorTotp", {
        userId: s.userId,
        secretCipher: "x",
        iv: "y",
        createdAt: Date.now(),
      });
    });
    expect(await q(as, api.auth.getMyStage.default)).toMatchObject({
      stage: "needs_totp_setup",
    });
  });

  test("истёкшая 2FA: session_expired; действующая: ready", async () => {
    const e = await setup({ doctorStatus: "pending", twoFactor: "expired" });
    await confirmTotp(e.t, e.s.userId as never);
    expect(await q(e.as, api.auth.getMyStage.default)).toMatchObject({
      stage: "session_expired",
    });
    const r = await setup({ doctorStatus: "pending", twoFactor: "valid" });
    await confirmTotp(r.t, r.s.userId as never);
    expect(await q(r.as, api.auth.getMyStage.default)).toMatchObject({ stage: "ready" });
  });
});

describe("completeRegistration", () => {
  test("пустое ФИО и длина больше 200", async () => {
    const { as } = await setup({ doctorStatus: null });
    expect(
      await m(as, api.auth.completeRegistration.default, { ...valid, fullName: "   " })
    ).toEqual({ ok: false, code: "invalid_input", field: "fullName" });
    expect(
      await m(as, api.auth.completeRegistration.default, {
        ...valid,
        specialty: "a".repeat(201),
      })
    ).toEqual({ ok: false, code: "invalid_input", field: "specialty" });
  });

  test("телефон abc", async () => {
    const { as } = await setup({ doctorStatus: null });
    expect(
      await m(as, api.auth.completeRegistration.default, { ...valid, phone: "abc" })
    ).toEqual({ ok: false, code: "invalid_input", field: "phone" });
  });

  test("запись doctors: web, pending, без clinicId/clinicRole, аудит", async () => {
    const { t, s, as } = await setup({ doctorStatus: null });
    await m(as, api.auth.completeRegistration.default, valid);
    const d = await t.run(async (ctx) => await ctx.db.query("doctors").first());
    expect(d).toMatchObject({
      userId: s.userId,
      origin: "web",
      status: "pending",
      clinic: valid.requestedClinic,
      requestedClinic: valid.requestedClinic,
      email: "d@x.kz",
      phone: "+77000000000",
    });
    expect(d?.clinicId).toBeUndefined();
    expect(d?.clinicRole).toBeUndefined();
    expect((await audits(t)).map((e) => e.event)).toContain("registration_completed");
  });

  test("повторный вызов: already_registered; админ: admin_account", async () => {
    const { as } = await setup({ doctorStatus: null });
    await m(as, api.auth.completeRegistration.default, valid);
    expect(await m(as, api.auth.completeRegistration.default, valid)).toEqual({
      ok: false,
      code: "already_registered",
    });
    const a = await setup({ doctorStatus: null, platformAdmin: true });
    expect(await m(a.as, api.auth.completeRegistration.default, valid)).toEqual({
      ok: false,
      code: "admin_account",
    });
  });
});

describe("аудит входа и выхода", () => {
  test("recordSessionStart: одна строка на сессию", async () => {
    const { t, s, as } = await setup({ doctorStatus: "pending" });
    await m(as, api.auth.recordSessionStart.default);
    await m(as, api.auth.recordSessionStart.default);
    const rows = (await audits(t)).filter((e) => e.event === "password_sign_in");
    expect(rows).toHaveLength(1);
    expect(rows[0].meta?.code).toBe(s.sessionId);
  });

  test("recordSignOut: sign_out, 2FA отозвана, стадия needs_totp", async () => {
    const { t, s, as } = await setup({ doctorStatus: "pending", twoFactor: "valid" });
    await confirmTotp(t, s.userId as never);
    expect(await q(as, api.auth.getMyStage.default)).toMatchObject({ stage: "ready" });
    expect(await m(as, api.auth.recordSignOut.default)).toEqual({ ok: true });
    expect((await audits(t)).map((e) => e.event)).toContain("sign_out");
    expect(await q(as, api.auth.getMyStage.default)).toMatchObject({ stage: "needs_totp" });
  });
});

describe("getMyProfile", () => {
  test("без 2FA: 2fa_required", async () => {
    const { as } = await setup({ doctorStatus: "pending" });
    expect(await q(as, api.profile.getMyProfile.default)).toEqual({
      ok: false,
      code: "2fa_required",
    });
  });

  test("pending с 2FA: данные регистрации, clinicName null", async () => {
    const { as } = await setup({ doctorStatus: "pending", twoFactor: "valid" });
    expect(await q(as, api.profile.getMyProfile.default)).toMatchObject({
      ok: true,
      fullName: "Test Doctor",
      email: "d@x.kz",
      status: "pending",
      clinicName: null,
      clinicRole: null,
    });
  });

  test("verified с клиникой: clinicName и clinicRole", async () => {
    const { as } = await setup({
      doctorStatus: "verified",
      withClinic: true,
      clinicRole: "owner",
      twoFactor: "valid",
    });
    expect(await q(as, api.profile.getMyProfile.default)).toMatchObject({
      status: "verified",
      clinicName: "Test Clinic",
      clinicRole: "owner",
    });
  });
});
