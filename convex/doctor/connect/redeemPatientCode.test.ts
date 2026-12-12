import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { anyApi } from "convex/server";
import { NEW_PROFILE } from "../../profiles/defaultProfile";
import { makeTest } from "../../test.setup";
import {
  asSession,
  seedAppUser,
  seedDoctorAccount,
  seedPhonePatient,
} from "../../test.fixtures";
import { api as appApi } from "../../_generated/api";
import { rateLimiter } from "../../rateLimit";
import { observerGuessKey } from "../../connect/utils/connectHmac";

const api = anyApi.doctor.connect;
type T = ReturnType<typeof makeTest>;
type Sess = ReturnType<typeof asSession>;
type Any = Record<string, unknown>;
const m = async (as: Sess, ref: unknown, args: Any): Promise<Any> =>
  (await as.mutation(ref as never, args as never)) as unknown as Any;

const NOW = Date.UTC(2026, 5, 10, 12, 0, 0);
const CODE = "12345";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

async function setup() {
  const t = makeTest();
  const patient = await seedPhonePatient(t, "+77011234567", {
    verified: true,
    observerCode: CODE,
    pushToken: true,
  });
  const d = await seedDoctorAccount(t, {
    email: "d@x.kz",
    twoFactor: "valid",
    withClinic: true,
  });
  return { t, patient, d, as: asSession(t, d.userId, d.sessionId) };
}
const redeem = (as: Sess, code: string) =>
  m(as, api.redeemPatientCode.default, { code });
const links = (t: T) =>
  t.run(async (ctx) => await ctx.db.query("observerLinks").collect());
const audits = (t: T) =>
  t.run(async (ctx) => await ctx.db.query("auditEvents").collect());

describe("redeemPatientCode", () => {
  test("успех: pending, аудит с targetUserId пациента без кода", async () => {
    const { t, patient, d, as } = await setup();
    expect(await redeem(as, CODE)).toEqual({ ok: true, status: "pending" });
    const all = await links(t);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({
      observerId: d.userId,
      patientId: patient.userId,
      status: "pending",
    });
    const created = (await audits(t)).filter(
      (a) => a.event === "connect_link_created",
    );
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      actorUserId: d.userId,
      targetUserId: patient.userId,
    });
    expect(JSON.stringify(created[0])).not.toContain(CODE);
  });

  test("повтор того же кода: pending, строка не дублируется", async () => {
    const { t, as } = await setup();
    await redeem(as, CODE);
    expect(await redeem(as, CODE)).toEqual({ ok: true, status: "pending" });
    expect(await links(t)).toHaveLength(1);
  });

  test("связь уже active: status active, новая запись не создаётся", async () => {
    const { t, patient, d, as } = await setup();
    await t.run(async (ctx) => {
      await ctx.db.insert("observerLinks", {
        observerId: d.userId,
        patientId: patient.userId,
        status: "active",
        requestedAt: NOW,
        confirmedAt: NOW,
      });
    });
    expect(await redeem(as, CODE)).toEqual({ ok: true, status: "active" });
    expect(await links(t)).toHaveLength(1);
  });

  test("неверный формат и несуществующий код: not_found", async () => {
    const { as } = await setup();
    expect(await redeem(as, "12a45")).toEqual({ ok: false, code: "not_found" });
    expect(await redeem(as, "00000")).toEqual({ ok: false, code: "not_found" });
  });

  test("свой код (врач = владелец кода): not_found", async () => {
    const { t, d, as } = await setup();
    await t.run(async (ctx) => {
      await ctx.db.insert("profiles", {
        userId: d.userId,
        ...NEW_PROFILE,
        observerCode: "55555",
      });
    });
    expect(await redeem(as, "55555")).toEqual({ ok: false, code: "not_found" });
    expect(await links(t)).toHaveLength(0);
  });

  test("declined менее 24 ч назад: not_accepted", async () => {
    const { t, patient, d, as } = await setup();
    await t.run(async (ctx) => {
      await ctx.db.insert("observerLinks", {
        observerId: d.userId,
        patientId: patient.userId,
        status: "declined",
        requestedAt: NOW - 3_600_000,
        respondedAt: NOW - 1_000,
      });
    });
    expect(await redeem(as, CODE)).toEqual({ ok: false, code: "not_accepted" });
    const all = await links(t);
    expect(all).toHaveLength(1);
    expect(all[0].status).toBe("declined");
  });

  test("20 живых pending у пациента: not_accepted", async () => {
    const { t, patient, as } = await setup();
    await t.run(async (ctx) => {
      for (let i = 0; i < 20; i++) {
        const other = await ctx.db.insert("users", {});
        await ctx.db.insert("observerLinks", {
          observerId: other,
          patientId: patient.userId,
          status: "pending",
          requestedAt: NOW,
        });
      }
    });
    expect(await redeem(as, CODE)).toEqual({ ok: false, code: "not_accepted" });
    expect(await links(t)).toHaveLength(20);
  });

  test("6-й ввод неверного кода: rate_limited без исключения, 7-й тоже", async () => {
    const { as } = await setup();
    for (let i = 0; i < 5; i++) {
      expect(await redeem(as, "99999")).toEqual({
        ok: false,
        code: "not_found",
      });
    }
    expect(await redeem(as, "99999")).toEqual({
      ok: false,
      code: "rate_limited",
    });
    expect(await redeem(as, "99999")).toEqual({
      ok: false,
      code: "rate_limited",
    });
  });

  test("шлюз: pending-врач и врач без 2FA получают Denied, связи нет", async () => {
    const { t } = await setup();
    const pending = await seedDoctorAccount(t, {
      email: "p@x.kz",
      doctorStatus: "pending",
      twoFactor: "valid",
      withClinic: true,
    });
    const no2fa = await seedDoctorAccount(t, { email: "n@x.kz" });
    const app = await seedAppUser(t);
    for (const s of [pending, no2fa, app]) {
      const r = await redeem(asSession(t, s.userId, s.sessionId), CODE);
      expect(r.ok).toBe(false);
    }
    expect(await links(t)).toHaveLength(0);
  });

  test("ни один вызов не создаёт active", async () => {
    const { t, as } = await setup();
    await redeem(as, CODE);
    await redeem(as, CODE);
    await redeem(as, "00000");
    expect((await links(t)).filter((l) => l.status === "active")).toHaveLength(0);
  });

  test("лимит пары общий: 5 через приложение + 1 через кабинет -> rate_limited", async () => {
    const { as } = await setup();
    for (let i = 0; i < 5; i++) {
      expect(
        await m(as, appApi.observers.redeemCode.default, {
          code: "99999",
          supportsPending: true,
        }),
      ).toMatchObject({ ok: false });
    }
    expect(await redeem(as, "99999")).toEqual({
      ok: false,
      code: "rate_limited",
    });
  });

  test("лимит пары общий: 5 через кабинет + 1 через приложение -> исключение", async () => {
    const { as } = await setup();
    for (let i = 0; i < 5; i++) {
      expect(await redeem(as, "99999")).toEqual({ ok: false, code: "not_found" });
    }
    await expect(
      m(as, appApi.observers.redeemCode.default, {
        code: "99999",
        supportsPending: true,
      }),
    ).rejects.toThrow();
  });

  test("ключ observerCodeGuess: HMAC 64 hex без открытого кода", async () => {
    const { d, as } = await setup();
    const keys: unknown[] = [];
    const original = rateLimiter.limit.bind(rateLimiter) as (...a: unknown[]) => unknown;
    vi.spyOn(rateLimiter, "limit").mockImplementation(((...a: unknown[]) => {
      if (a[1] === "observerCodeGuess") {
        keys.push((a[2] as { key: string }).key);
      }
      return original(...a);
    }) as never);
    await redeem(as, "99999");
    expect(keys).toEqual([await observerGuessKey(d.userId, "99999")]);
    expect(String(keys[0])).toMatch(/^[0-9a-f]{64}$/);
    expect(String(keys[0])).not.toContain("99999");
  });

  test("без секрета: rate_limited, лимитер не списан, связи нет", async () => {
    const { t, as } = await setup();
    const limit = vi.spyOn(rateLimiter, "limit");
    vi.stubEnv("CONNECT_HASH_SECRET", "");
    expect(await redeem(as, CODE)).toEqual({ ok: false, code: "rate_limited" });
    expect(limit).not.toHaveBeenCalled();
    expect(await links(t)).toHaveLength(0);
  });
});
