import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { anyApi } from "convex/server";
import { makeTest } from "../../test.setup";
import { asSession, seedAppUser, seedDoctorAccount } from "../../test.fixtures";
import { rateLimiter } from "../../rateLimit";
import { phoneLimiterKey } from "../../connect/utils/codeHash";
import testingConfig from "../../../config/testingConfig";

const api = anyApi.doctor.connect;
type T = ReturnType<typeof makeTest>;
type Sess = ReturnType<typeof asSession>;
type Any = Record<string, unknown>;
const m = async (as: Sess, ref: unknown, args: Any): Promise<Any> =>
  (await as.mutation(ref as never, args as never)) as unknown as Any;
const q = async (as: Sess, ref: unknown, args: Any): Promise<Any> =>
  (await as.query(ref as never, args as never)) as unknown as Any;

// Полные фейковые таймеры: запланированный sendCode не выполняется.
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-26T10:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

// KZ: +7 701 NNN NN NN (7 цифр после 701)
const e164 = (n: number) => `+7701${String(1000000 + n)}`;
const raw = (n: number) => `8 701 ${String(1000000 + n)}`;

async function setup() {
  const t = makeTest();
  const d = await seedDoctorAccount(t, { email: "d@x.kz", twoFactor: "valid", withClinic: true });
  return { t, d, as: asSession(t, d.userId, d.sessionId) };
}
const rows = (t: T) =>
  t.run(async (ctx) => await ctx.db.query("phoneConnections").collect());
const scheduled = (t: T) =>
  t.run(async (ctx) => await ctx.db.system.query("_scheduled_functions").collect());
const start = (as: Sess, n: number) =>
  m(as, api.startPhone.default, { country: "KZ", phone: raw(n) });
const remaining = (t: T, name: "connectPhoneSend" | "connectGlobal", key?: string) =>
  t.run(async (ctx) => {
    const r = await rateLimiter.getValue(
      ctx,
      name,
      key === undefined ? {} : { key },
    );
    return r.value;
  });

describe("startPhone", () => {
  test("шлюз: pending, без 2FA, пациентский аккаунт -> отказ, ничего не создано", async () => {
    const t = makeTest();
    const pending = await seedDoctorAccount(t, {
      email: "p@x.kz",
      doctorStatus: "pending",
      twoFactor: "valid",
      withClinic: true,
    });
    const no2fa = await seedDoctorAccount(t, { email: "n@x.kz" });
    const app = await seedAppUser(t);
    const codes = [];
    for (const s of [pending, no2fa, app]) {
      const r = await start(asSession(t, s.userId, s.sessionId), 1);
      codes.push(r.code);
      expect(r.ok).toBe(false);
    }
    expect(codes).toEqual(["not_verified", "2fa_required", "not_doctor_account"]);
    expect(await rows(t)).toHaveLength(0);
    expect(await scheduled(t)).toHaveLength(0);
  });

  test("повтор для той же строки: sendGeneration 2 и задание с generation 2", async () => {
    const { t, as } = await setup();
    const r1 = await start(as, 1);
    const r2 = await start(as, 1);
    expect(r2.connectionId).toBe(r1.connectionId);
    const all = await rows(t);
    expect(all).toHaveLength(1);
    expect(all[0].sendGeneration).toBe(2);
    const sch = await scheduled(t);
    expect(sch.map((s): unknown => s.args)).toEqual([
      [{ connectionId: r1.connectionId, generation: 1 }],
      [{ connectionId: r1.connectionId, generation: 2 }],
    ]);
  });

  test("успех: строка, маска, scheduler с { connectionId, generation }, аудит без номера", async () => {
    const { t, d, as } = await setup();
    const r = await m(as, api.startPhone.default, {
      country: "KZ",
      phone: "8 701 123 45 67",
    });
    expect(r.ok).toBe(true);
    expect(r.phoneMasked).toBe("+7 *** ***-45-67");
    const all = await rows(t);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({
      status: "awaiting_code",
      sendState: "sending",
      phone: "+77011234567",
      attempts: 0,
      sendGeneration: 1,
    });
    const sch = await scheduled(t);
    expect(sch).toHaveLength(1);
    expect(sch[0].args).toEqual([{ connectionId: r.connectionId, generation: 1 }]);
    const audits = await t.run(
      async (ctx) => await ctx.db.query("auditEvents").collect(),
    );
    const a = audits.filter((x) => x.event === "connect_code_requested");
    expect(a).toHaveLength(1);
    expect(a[0].actorUserId).toBe(d.userId);
    expect(JSON.stringify(a[0])).not.toContain("7011234567");
  });

  test("невалидные номера и ревьюерский -> invalid_phone, лимиты не списаны", async () => {
    const { t, as } = await setup();
    for (let i = 0; i < 25; i++) {
      const r = await m(as, api.startPhone.default, { country: "KZ", phone: "123" });
      expect(r).toEqual({ ok: false, code: "invalid_phone" });
    }
    const rev = await m(as, api.startPhone.default, {
      country: "KZ",
      phone: testingConfig.reviewerPhone,
    });
    expect(rev.code).toBe("invalid_phone");
    expect((await start(as, 1)).ok).toBe(true);
    expect(await rows(t)).toHaveLength(1);
  });

  test("лимиты: 20 новых ок, 21-й отказ без списаний; повторы 3/час", async () => {
    const { t, as } = await setup();
    for (let i = 1; i <= 20; i++) expect((await start(as, i)).ok).toBe(true);
    const r21 = await start(as, 21);
    expect(r21).toEqual({ ok: false, code: "rate_limited" });
    const key21 = await phoneLimiterKey(e164(21));
    expect(key21).not.toBeNull();
    expect(await remaining(t, "connectPhoneSend", key21 ?? undefined)).toBe(3);
    expect(await remaining(t, "connectGlobal")).toBe(200 - 20);

    // номер №1: 2-я и 3-я отправки идут без расхода connectNewNumbers
    expect((await start(as, 1)).ok).toBe(true);
    expect((await start(as, 1)).ok).toBe(true);
    expect(await remaining(t, "connectGlobal")).toBe(200 - 22);
    // 4-я за час: отказ и connectGlobal не тронут
    expect(await start(as, 1)).toEqual({ ok: false, code: "rate_limited" });
    expect(await remaining(t, "connectGlobal")).toBe(200 - 22);
    expect(await rows(t)).toHaveLength(20);
  });

  test("awaiting_install на этот номер -> already_pending, отправки нет", async () => {
    const { t, d, as } = await setup();
    await t.run(async (ctx) => {
      const now = Date.now();
      await ctx.db.insert("phoneConnections", {
        doctorUserId: d.userId,
        phone: e164(5),
        phoneMasked: "+7 *** ***-00-05",
        status: "awaiting_install",
        sendState: "sent",
        attempts: 0,
        createdAt: now,
        expiresAt: now + 1000,
      });
    });
    expect(await start(as, 5)).toEqual({ ok: false, code: "already_pending" });
    expect(await scheduled(t)).toHaveLength(0);
  });
});

describe("getConnection", () => {
  test("своя строка без phone/codeHash; чужая -> not_found; pending -> not_verified", async () => {
    const { t, as } = await setup();
    const r = await start(as, 1);
    const own = await q(as, api.getConnection.default, {
      connectionId: r.connectionId,
    });
    expect(own).toMatchObject({
      ok: true,
      status: "awaiting_code",
      sendState: "sending",
      sendError: null,
      phoneMasked: r.phoneMasked,
      codeExpiresAt: null,
      attemptsLeft: 5,
    });
    expect(own).not.toHaveProperty("phone");
    expect(own).not.toHaveProperty("codeHash");

    const other = await seedDoctorAccount(t, { email: "o@x.kz", twoFactor: "valid", withClinic: true });
    const asOther = asSession(t, other.userId, other.sessionId);
    expect(
      await q(asOther, api.getConnection.default, { connectionId: r.connectionId }),
    ).toEqual({ ok: false, code: "not_found" });

    const pending = await seedDoctorAccount(t, {
      email: "p@x.kz",
      doctorStatus: "pending",
      twoFactor: "valid",
      withClinic: true,
    });
    const res = await q(
      asSession(t, pending.userId, pending.sessionId),
      api.getConnection.default,
      { connectionId: r.connectionId },
    );
    expect(res.code).toBe("not_verified");
  });

  test("без секрета: rate_limited, строка не создана, лимиты не списаны, sendCode не запланирован", async () => {
    const { t, as } = await setup();
    const globalBefore = await remaining(t, "connectGlobal");
    vi.stubEnv("CONNECT_HASH_SECRET", "");
    try {
      const r = await start(as, 1);
      expect(r).toEqual({ ok: false, code: "rate_limited" });
    } finally {
      vi.unstubAllEnvs();
    }
    expect(await rows(t)).toHaveLength(0);
    expect(await scheduled(t)).toHaveLength(0);
    expect(await remaining(t, "connectGlobal")).toBe(globalBefore);
    // connectNewNumbers не списан: все 20 новых номеров проходят.
    for (let i = 1; i <= 20; i++) expect((await start(as, i)).ok).toBe(true);
  });
});
