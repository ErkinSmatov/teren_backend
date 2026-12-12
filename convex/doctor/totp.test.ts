import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { anyApi } from "convex/server";
import * as OTPAuth from "otpauth";
import { encodeBase64 } from "@oslojs/encoding";
import { makeTest } from "../test.setup";
import { asSession, seedDoctorAccount } from "../test.fixtures";

const api = anyApi.doctor.auth;
type Res = {
  ok: boolean;
  code?: string;
  retryAfterMs?: number;
  uri: string;
  secretBase32: string;
};
type Sess = ReturnType<typeof asSession>;
const call = async (
  as: Sess,
  ref: unknown,
  args: Record<string, string>
): Promise<Res> => (await as.mutation(ref as never, args as never)) as unknown as Res;
const codeAt = (secret: string, ts: number) =>
  new OTPAuth.TOTP({
    secret: OTPAuth.Secret.fromBase32(secret),
    digits: 6,
    period: 30,
    algorithm: "SHA1",
  }).generate({ timestamp: ts });
const wrong = (secret: string) => {
  const good = codeAt(secret, Date.now());
  return good === "000000" ? "111111" : "000000";
};

beforeEach(() => {
  process.env.TOTP_ENC_KEY = encodeBase64(crypto.getRandomValues(new Uint8Array(32)));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-23T10:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

async function setup(opts: { doctorStatus?: "pending" | null; platformAdmin?: boolean } = {}) {
  const t = makeTest();
  const s = await seedDoctorAccount(t, { email: "d@x.kz", doctorStatus: "pending", ...opts });
  return { t, s, as: asSession(t, s.userId, s.sessionId) };
}
const auditEvents = (t: ReturnType<typeof makeTest>) =>
  t.run(async (ctx) => (await ctx.db.query("auditEvents").collect()).map((e) => e.event));

describe("настройка TOTP", () => {
  test("без профиля врача и не админ: profile_required", async () => {
    const { as } = await setup({ doctorStatus: null });
    expect(await call(as, api.beginTotpEnrollment.default, {})).toEqual({
      ok: false,
      code: "profile_required",
    });
  });

  test("begin: uri, секрет не в открытом виде, повторный begin меняет секрет", async () => {
    const { t, as } = await setup();
    const r = await call(as, api.beginTotpEnrollment.default, {});
    expect(r.ok).toBe(true);
    expect(r.uri.startsWith("otpauth://totp/TerenDesk")).toBe(true);
    const row = await t.run(async (ctx) => await ctx.db.query("doctorTotp").first());
    expect(JSON.stringify(row)).not.toContain(r.secretBase32);
    expect(row?.confirmedAt).toBeUndefined();
    const r2 = await call(as, api.beginTotpEnrollment.default, {});
    expect(r2.secretBase32).not.toBe(r.secretBase32);
    const rows = await t.run(async (ctx) => await ctx.db.query("doctorTotp").collect());
    expect(rows).toHaveLength(1);
  });

  test("confirm верным кодом: confirmedAt, doctorSessions 12 ч, totp_enrolled; затем begin: already_enrolled", async () => {
    const { t, s, as } = await setup();
    const b = await call(as, api.beginTotpEnrollment.default, {});
    const res = await call(as, api.confirmTotpEnrollment.default, {
      code: codeAt(b.secretBase32, Date.now()),
    });
    expect(res).toEqual({ ok: true });
    const state = await t.run(async (ctx) => ({
      totp: await ctx.db.query("doctorTotp").first(),
      ds: await ctx.db.query("doctorSessions").first(),
    }));
    expect(state.totp?.confirmedAt).toBe(Date.now());
    expect(state.ds?.sessionId).toBe(s.sessionId);
    expect(state.ds?.expiresAt).toBe(Date.now() + 12 * 60 * 60 * 1000);
    expect(await auditEvents(t)).toContain("totp_enrolled");
    expect(await call(as, api.beginTotpEnrollment.default, {})).toEqual({
      ok: false,
      code: "already_enrolled",
    });
  });
});

describe("confirm с неверным кодом", () => {
  test("invalid_code, confirmedAt и doctorSessions не созданы, аудит totp_failed", async () => {
    const { t, as } = await setup();
    const b = await call(as, api.beginTotpEnrollment.default, {});
    const res = await call(as, api.confirmTotpEnrollment.default, { code: wrong(b.secretBase32) });
    expect(res).toEqual({ ok: false, code: "invalid_code" });
    const state = await t.run(async (ctx) => ({
      totp: await ctx.db.query("doctorTotp").first(),
      ds: await ctx.db.query("doctorSessions").collect(),
    }));
    expect(state.totp?.confirmedAt).toBeUndefined();
    expect(state.ds).toHaveLength(0);
    expect(await auditEvents(t)).toContain("totp_failed");
  });
});

async function enrolled() {
  const ctx = await setup();
  const b = await call(ctx.as, api.beginTotpEnrollment.default, {});
  await call(ctx.as, api.confirmTotpEnrollment.default, {
    code: codeAt(b.secretBase32, Date.now()),
  });
  // Новый вход: 2FA сессии нет, следующий шаг TOTP.
  await ctx.t.run(async (c) => {
    for (const d of await c.db.query("doctorSessions").collect()) await c.db.delete(d._id);
  });
  vi.setSystemTime(Date.now() + 60_000);
  return { ...ctx, secret: b.secretBase32 };
}

describe("verifyTotp", () => {
  test("до настройки: not_enrolled", async () => {
    const { as } = await setup();
    expect(await call(as, api.verifyTotp.default, { code: "123456" })).toEqual({
      ok: false,
      code: "not_enrolled",
    });
  });

  test("верный код: doctorSessions и totp_verified; повтор того же шага: invalid_code", async () => {
    const { t, as, secret } = await enrolled();
    const code = codeAt(secret, Date.now());
    expect(await call(as, api.verifyTotp.default, { code })).toEqual({ ok: true });
    expect(await t.run(async (c) => (await c.db.query("doctorSessions").collect()).length)).toBe(1);
    expect(await auditEvents(t)).toContain("totp_verified");
    // Новая сессия того же врача, тот же шаг.
    const s2 = await t.run(async (c) => {
      const row = await c.db.query("doctorTotp").first();
      if (row === null) throw new Error("no totp row");
      return await c.db.insert("authSessions", {
        userId: row.userId,
        expirationTime: Date.now() + 1e9,
      });
    });
    const userId = await t.run(async (c) => {
      const row = await c.db.query("doctorTotp").first();
      if (row === null) throw new Error("no totp row");
      return row.userId;
    });
    const res = await call(asSession(t, userId, s2), api.verifyTotp.default, { code });
    expect(res).toEqual({ ok: false, code: "invalid_code" });
  });

  test("5 неверных: totp_failed; 6-я даже с верным кодом: locked", async () => {
    const { t, as, secret } = await enrolled();
    for (let i = 0; i < 5; i++) {
      expect(await call(as, api.verifyTotp.default, { code: wrong(secret) })).toEqual({
        ok: false,
        code: "invalid_code",
      });
    }
    const res = await call(as, api.verifyTotp.default, { code: codeAt(secret, Date.now()) });
    expect(res.ok).toBe(false);
    expect(res.code).toBe("locked");
    expect(res.retryAfterMs).toBeGreaterThan(0);
    const events = await auditEvents(t);
    expect(events.filter((e) => e === "totp_failed")).toHaveLength(5);
    expect(events).toContain("totp_locked");
  });

  test("истёкшая doctorSessions этой сессии: session_expired", async () => {
    const { t, as, secret } = await enrolled();
    expect(
      await call(as, api.verifyTotp.default, { code: codeAt(secret, Date.now()) })
    ).toEqual({ ok: true });
    vi.setSystemTime(Date.now() + 13 * 60 * 60 * 1000);
    expect(
      await call(as, api.verifyTotp.default, { code: codeAt(secret, Date.now()) })
    ).toEqual({ ok: false, code: "session_expired" });
    expect(t).toBeDefined();
  });

  test("пациентский аккаунт: not_doctor_account", async () => {
    const t = makeTest();
    const s = await seedDoctorAccount(t, {
      email: "p@x.kz",
      doctorAccount: false,
      doctorStatus: null,
    });
    const as = asSession(t, s.userId, s.sessionId);
    expect(await call(as, api.verifyTotp.default, { code: "123456" })).toEqual({
      ok: false,
      code: "not_doctor_account",
    });
    expect(await call(as, api.beginTotpEnrollment.default, {})).toEqual({
      ok: false,
      code: "not_doctor_account",
    });
  });
});
