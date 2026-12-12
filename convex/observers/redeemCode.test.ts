// Характеризационные тесты redeemCode (Фаза 81, план 01): фиксируют поведение
// Фазы 78 до выноса ядра в план 81-03. redeemCode.ts этими тестами не меняется.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Id } from "../_generated/dataModel";
import { api } from "../_generated/api";
import { makeTest } from "../test.setup";
import { asSession, seedAppUser, seedPhonePatient } from "../test.fixtures";
import { rateLimiter } from "../rateLimit";
import { observerGuessKey } from "../connect/utils/connectHmac";
import {
  DECLINE_COOLDOWN_MS,
  PENDING_EXPIRY_MS,
  REDEEM_ERRORS,
} from "@/lib/observers/linkStatus";

type T = ReturnType<typeof makeTest>;

// День по UTC, пояс токена 0: тихие часы push не мешают.
const NOW = Date.UTC(2026, 5, 10, 12, 0, 0);
const CODE = "12345";
const HOUR_MS = 60 * 60 * 1000;

beforeEach(() => {
  // Полная подмена таймеров: запланированный push не исполняется после теста.
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

async function setup(opts: { pushToken?: boolean } = { pushToken: true }) {
  const t = makeTest();
  const patient = await seedPhonePatient(t, "+77011234567", {
    verified: true,
    observerCode: CODE,
    pushToken: opts.pushToken,
  });
  const observer = await seedAppUser(t);
  return { t, patient, observer };
}

function asUser(t: T, u: { userId: Id<"users">; sessionId: Id<"authSessions"> }) {
  return asSession(t, u.userId, u.sessionId);
}

async function linksOf(t: T, patientId: Id<"users">) {
  return await t.run(async (ctx) =>
    ctx.db
      .query("observerLinks")
      .withIndex("byPatientId", (q) => q.eq("patientId", patientId))
      .collect()
  );
}

async function scheduledPushes(t: T) {
  return await t.run(async (ctx) => {
    const rows = await ctx.db.system.query("_scheduled_functions").collect();
    return rows.filter((r) => r.name.includes("sendPushNotification"));
  });
}

describe("redeemCode: ошибки формата и поиска", () => {
  test("неверный формат: нейтральная ошибка с supportsPending", async () => {
    const { t, observer } = await setup();
    const res = await asUser(t, observer).mutation(api.observers.redeemCode.default, {
      code: "12a45",
      supportsPending: true,
    });
    expect(res).toEqual({ ok: false, error: REDEEM_ERRORS.notFound });
  });

  test("неверный формат без supportsPending: бросает Code not found", async () => {
    const { t, observer } = await setup();
    await expect(
      asUser(t, observer).mutation(api.observers.redeemCode.default, { code: "12a45" })
    ).rejects.toThrow("Code not found");
  });

  test("12 вызовов неверного формата не списывают лимит: валидный код проходит", async () => {
    const { t, patient, observer } = await setup();
    const me = asUser(t, observer);
    for (let i = 0; i < 12; i++) {
      const res = await me.mutation(api.observers.redeemCode.default, {
        code: "abc",
        supportsPending: true,
      });
      expect(res).toEqual({ ok: false, error: REDEEM_ERRORS.notFound });
    }
    const ok = await me.mutation(api.observers.redeemCode.default, {
      code: CODE,
      supportsPending: true,
    });
    expect(ok).toMatchObject({ ok: true, status: "pending" });
    expect(await linksOf(t, patient.userId)).toHaveLength(1);
  });

  test("несуществующий код: notFound, а legacy получает null", async () => {
    const { t, observer } = await setup();
    const me = asUser(t, observer);
    const res = await me.mutation(api.observers.redeemCode.default, {
      code: "00000",
      supportsPending: true,
    });
    expect(res).toEqual({ ok: false, error: REDEEM_ERRORS.notFound });
    const legacy = await me.mutation(api.observers.redeemCode.default, {
      code: "00000",
    });
    expect(legacy).toBeNull();
  });

  test("свой код: CANNOT_OBSERVE_SELF", async () => {
    const { t, patient } = await setup();
    const res = await asUser(t, patient).mutation(api.observers.redeemCode.default, {
      code: CODE,
      supportsPending: true,
    });
    expect(res).toEqual({ ok: false, error: REDEEM_ERRORS.self });
  });
});

describe("redeemCode: успешный запрос и push", () => {
  test("валидный код: pending-связь и один push с дедупом lastNotifiedAt", async () => {
    const { t, patient, observer } = await setup();
    const res = await asUser(t, observer).mutation(api.observers.redeemCode.default, {
      code: CODE,
      supportsPending: true,
    });
    expect(res).toMatchObject({ ok: true, status: "pending" });
    const links = await linksOf(t, patient.userId);
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({
      observerId: observer.userId,
      patientId: patient.userId,
      status: "pending",
      requestedAt: NOW,
      lastNotifiedAt: NOW,
    });
    const pushes = await scheduledPushes(t);
    expect(pushes).toHaveLength(1);
    const msg = (
      pushes[0].args[0] as { messages: { title: string; data: { url: string } }[] }
    ).messages[0];
    expect(msg.title).toBe("Запрос на наблюдение");
    expect(msg.data.url).toBe("/app/(tabs)/maps");
  });

  test("повторный ввод того же кода: тот же linkId, второй push не планируется", async () => {
    const { t, patient, observer } = await setup();
    const me = asUser(t, observer);
    const first = await me.mutation(api.observers.redeemCode.default, {
      code: CODE,
      supportsPending: true,
    });
    const second = await me.mutation(api.observers.redeemCode.default, {
      code: CODE,
      supportsPending: true,
    });
    expect(second).toEqual(first);
    expect(await linksOf(t, patient.userId)).toHaveLength(1);
    expect(await scheduledPushes(t)).toHaveLength(1);
  });

  test("legacy-успех возвращает строку-Id связи", async () => {
    const { t, patient, observer } = await setup();
    const res = await asUser(t, observer).mutation(api.observers.redeemCode.default, {
      code: CODE,
    });
    const links = await linksOf(t, patient.userId);
    expect(typeof res).toBe("string");
    expect(res).toBe(links[0]._id);
  });
});

describe("redeemCode: статусы связи", () => {
  test("declined менее 24 ч назад: notAccepted, строка не меняется", async () => {
    const { t, patient, observer } = await setup();
    await t.run(async (ctx) => {
      await ctx.db.insert("observerLinks", {
        observerId: observer.userId,
        patientId: patient.userId,
        status: "declined",
        requestedAt: NOW - 2 * HOUR_MS,
        respondedAt: NOW - HOUR_MS,
      });
    });
    const res = await asUser(t, observer).mutation(api.observers.redeemCode.default, {
      code: CODE,
      supportsPending: true,
    });
    expect(res).toEqual({ ok: false, error: REDEEM_ERRORS.notAccepted });
    const links = await linksOf(t, patient.userId);
    expect(links).toHaveLength(1);
    expect(links[0].status).toBe("declined");
    // Граница: спустя cooldown повторный запрос разрешён.
    vi.setSystemTime(NOW + DECLINE_COOLDOWN_MS);
    const later = await asUser(t, observer).mutation(api.observers.redeemCode.default, {
      code: CODE,
      supportsPending: true,
    });
    expect(later).toMatchObject({ ok: true, status: "pending" });
  });

  test("revoked: та же строка снова pending, respondedAt и endedBy очищены", async () => {
    const { t, patient, observer } = await setup();
    const linkId = await t.run(async (ctx) =>
      ctx.db.insert("observerLinks", {
        observerId: observer.userId,
        patientId: patient.userId,
        status: "revoked",
        requestedAt: NOW - 5 * 24 * HOUR_MS,
        respondedAt: NOW - 4 * 24 * HOUR_MS,
        endedBy: "patient",
      })
    );
    const res = await asUser(t, observer).mutation(api.observers.redeemCode.default, {
      code: CODE,
      supportsPending: true,
    });
    expect(res).toMatchObject({ ok: true, linkId, status: "pending" });
    const links = await linksOf(t, patient.userId);
    expect(links).toHaveLength(1);
    expect(links[0].status).toBe("pending");
    expect(links[0].requestedAt).toBe(NOW);
    expect(links[0].respondedAt).toBeUndefined();
    expect(links[0].endedBy).toBeUndefined();
  });

  test("pending старше 14 дней считается expired: запрос обновляет requestedAt", async () => {
    const { t, patient, observer } = await setup();
    const linkId = await t.run(async (ctx) =>
      ctx.db.insert("observerLinks", {
        observerId: observer.userId,
        patientId: patient.userId,
        status: "pending",
        requestedAt: NOW - PENDING_EXPIRY_MS - HOUR_MS,
      })
    );
    const res = await asUser(t, observer).mutation(api.observers.redeemCode.default, {
      code: CODE,
      supportsPending: true,
    });
    expect(res).toMatchObject({ ok: true, linkId, status: "pending" });
    const links = await linksOf(t, patient.userId);
    expect(links).toHaveLength(1);
    expect(links[0].requestedAt).toBe(NOW);
  });
});

describe("redeemCode: потолок и лимиты", () => {
  test("20 живых pending: 21-й наблюдатель получает notAccepted, строка не создаётся", async () => {
    const { t, patient } = await setup({ pushToken: false });
    await t.run(async (ctx) => {
      for (let i = 0; i < 20; i++) {
        const observerId = await ctx.db.insert("users", {});
        await ctx.db.insert("observerLinks", {
          observerId,
          patientId: patient.userId,
          status: "pending",
          requestedAt: NOW - HOUR_MS,
        });
      }
    });
    const extra = await seedAppUser(t);
    const res = await asUser(t, extra).mutation(api.observers.redeemCode.default, {
      code: CODE,
      supportsPending: true,
    });
    expect(res).toEqual({ ok: false, error: REDEEM_ERRORS.notAccepted });
    expect(await linksOf(t, patient.userId)).toHaveLength(20);
  });

  test("observerCodeGuess: 6-й ввод одного кода за час отклоняется лимитером", async () => {
    const { t, observer } = await setup();
    const me = asUser(t, observer);
    for (let i = 0; i < 5; i++) {
      const res = await me.mutation(api.observers.redeemCode.default, {
        code: "99999",
        supportsPending: true,
      });
      expect(res).toEqual({ ok: false, error: REDEEM_ERRORS.notFound });
    }
    await expect(
      me.mutation(api.observers.redeemCode.default, {
        code: "99999",
        supportsPending: true,
      })
    ).rejects.toThrow();
  });

  test("ключ observerCodeGuess: HMAC 64 hex без открытого кода (81-21)", async () => {
    const { t, observer } = await setup();
    const keys: unknown[] = [];
    const original = rateLimiter.limit.bind(rateLimiter) as (...a: unknown[]) => unknown;
    vi.spyOn(rateLimiter, "limit").mockImplementation(((...a: unknown[]) => {
      if (a[1] === "observerCodeGuess") {
        keys.push((a[2] as { key: string }).key);
      }
      return original(...a);
    }) as never);
    await asUser(t, observer).mutation(api.observers.redeemCode.default, {
      code: "99999",
      supportsPending: true,
    });
    expect(keys).toEqual([await observerGuessKey(observer.userId, "99999")]);
    expect(String(keys[0])).toMatch(/^[0-9a-f]{64}$/);
    expect(String(keys[0])).not.toContain("99999");
  });

  test("без секрета: отказ до лимитов (новый клиент notFound, legacy бросает)", async () => {
    const { t, observer } = await setup();
    const limit = vi.spyOn(rateLimiter, "limit");
    vi.stubEnv("CONNECT_HASH_SECRET", "");
    const me = asUser(t, observer);
    expect(
      await me.mutation(api.observers.redeemCode.default, {
        code: CODE,
        supportsPending: true,
      })
    ).toEqual({ ok: false, error: REDEEM_ERRORS.notFound });
    await expect(
      me.mutation(api.observers.redeemCode.default, { code: CODE })
    ).rejects.toThrow("Code not found");
    expect(limit).not.toHaveBeenCalled();
  });
});
