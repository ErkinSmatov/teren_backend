import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { anyApi } from "convex/server";
import type { Id } from "../../_generated/dataModel";
import { makeTest } from "../../test.setup";
import {
  asSession,
  seedAppUser,
  seedDoctorAccount,
  seedPhonePatient,
} from "../../test.fixtures";
import { rateLimiter } from "../../rateLimit";
import { hashConnectCode } from "../../connect/utils/codeHash";

const api = anyApi.doctor.connect;
type T = ReturnType<typeof makeTest>;
type Sess = ReturnType<typeof asSession>;
type Any = Record<string, unknown>;
const m = async (as: Sess, ref: unknown, args: Any): Promise<Any> =>
  (await as.mutation(ref as never, args as never)) as unknown as Any;

const NOW = new Date("2026-11-26T10:00:00Z").getTime();
const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;
const PHONE = "+77011234567";
const CODE = "123456";
const WRONG = "654321";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

async function setup() {
  const t = makeTest();
  const d = await seedDoctorAccount(t, { email: "d@x.kz", twoFactor: "valid", withClinic: true });
  return { t, d, as: asSession(t, d.userId, d.sessionId) };
}

// Строка awaiting_code с известным кодом (как после issueCode).
async function seedRow(
  t: T,
  doctorUserId: Id<"users">,
  over: { phone?: string; withCode?: boolean; status?: "awaiting_code" | "awaiting_install" } = {},
) {
  return await t.run(async (ctx) => {
    const id = await ctx.db.insert("phoneConnections", {
      doctorUserId,
      phone: over.phone ?? PHONE,
      phoneMasked: "+7 *** ***-45-67",
      status: over.status ?? "awaiting_code",
      sendState: "sent",
      attempts: 0,
      createdAt: NOW,
      expiresAt: NOW + DAY,
    });
    if (over.withCode !== false) {
      const codeHash = await hashConnectCode(id, CODE);
      if (codeHash === null) throw new Error("test secret missing");
      await ctx.db.patch(id, {
        codeHash,
        codeExpiresAt: NOW + 10 * MIN,
      });
    }
    return id;
  });
}

const getRow = (t: T, id: Id<"phoneConnections">) =>
  t.run(async (ctx) => await ctx.db.get(id));
const confirm = (as: Sess, connectionId: Id<"phoneConnections">, code: string) =>
  m(as, api.confirmPhone.default, { connectionId, code });
const audits = (t: T) =>
  t.run(async (ctx) => await ctx.db.query("auditEvents").collect());
const scheduled = (t: T) =>
  t.run(async (ctx) => await ctx.db.system.query("_scheduled_functions").collect());

describe("confirmPhone", () => {
  test("верный код, пациента нет -> awaiting_install на 30 дней, номер сохранён", async () => {
    const { t, d, as } = await setup();
    const id = await seedRow(t, d.userId);
    const r = await confirm(as, id, CODE);
    expect(r).toEqual({ ok: true, status: "awaiting_install" });
    const row = await getRow(t, id);
    expect(row).toMatchObject({
      status: "awaiting_install",
      phone: PHONE,
      confirmedAt: NOW,
      expiresAt: NOW + 30 * DAY,
    });
    expect(row?.codeHash).toBeUndefined();
    expect(row?.codeExpiresAt).toBeUndefined();
    expect((await audits(t)).filter((e) => e.event === "connect_phone_confirmed")).toHaveLength(1);
  });

  test("верный код + подтверждённый пациент -> pending, push, phone удалён", async () => {
    const { t, d, as } = await setup();
    const p = await seedPhonePatient(t, PHONE, { verified: true, pushToken: true });
    const id = await seedRow(t, d.userId);
    const r = await confirm(as, id, CODE);
    expect(r).toEqual({ ok: true, status: "awaiting_patient" });
    const row = await getRow(t, id);
    expect(row?.status).toBe("awaiting_patient");
    expect(row?.phone).toBeUndefined();
    expect(row?.codeHash).toBeUndefined();
    const links = await t.run(async (ctx) => await ctx.db.query("observerLinks").collect());
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ observerId: d.userId, patientId: p.userId, status: "pending" });
    expect(row?.linkId).toBe(links[0]._id);
    expect((await scheduled(t)).length).toBe(1);
    const events = (await audits(t)).map((e) => e.event);
    expect(events).toContain("connect_phone_confirmed");
    expect(events).toContain("connect_link_created");
  });

  test("верный код + только «призрак» -> awaiting_install", async () => {
    const { t, d, as } = await setup();
    await seedPhonePatient(t, PHONE, { verified: false });
    const id = await seedRow(t, d.userId);
    expect(await confirm(as, id, CODE)).toEqual({ ok: true, status: "awaiting_install" });
    expect(await t.run(async (ctx) => await ctx.db.query("observerLinks").collect())).toHaveLength(0);
  });

  test("неверный код -> invalid_code, attempts = 1 сохранён", async () => {
    const { t, d, as } = await setup();
    const id = await seedRow(t, d.userId);
    expect(await confirm(as, id, WRONG)).toEqual({ ok: false, code: "invalid_code", attemptsLeft: 4 });
    expect((await getRow(t, id))?.attempts).toBe(1);
    // лимит тоже списан и не откатился: следующий верный код проходит
    expect((await confirm(as, id, CODE)).ok).toBe(true);
  });

  test("5 неверных -> too_many_attempts, codeHash удалён, верный код -> code_expired", async () => {
    const { t, d, as } = await setup();
    const id = await seedRow(t, d.userId);
    for (let i = 1; i <= 4; i++) {
      expect(await confirm(as, id, WRONG)).toEqual({
        ok: false,
        code: "invalid_code",
        attemptsLeft: 5 - i,
      });
    }
    expect(await confirm(as, id, WRONG)).toEqual({ ok: false, code: "too_many_attempts" });
    const row = await getRow(t, id);
    expect(row?.codeHash).toBeUndefined();
    expect(row?.attempts).toBe(5);
    expect(await confirm(as, id, CODE)).toEqual({ ok: false, code: "code_expired" });
  });

  test("код старше 10 минут -> code_expired", async () => {
    const { t, d, as } = await setup();
    const id = await seedRow(t, d.userId);
    vi.setSystemTime(NOW + 11 * MIN);
    expect(await confirm(as, id, CODE)).toEqual({ ok: false, code: "code_expired" });
    expect((await getRow(t, id))?.status).toBe("awaiting_code");
  });

  test("доставка не удалась (нет codeHash) -> code_expired", async () => {
    const { t, d, as } = await setup();
    const id = await seedRow(t, d.userId, { withCode: false });
    await t.run(async (ctx) => {
      await ctx.db.patch(id, { sendState: "failed", sendError: "x" });
    });
    expect(await confirm(as, id, CODE)).toEqual({ ok: false, code: "code_expired" });
  });

  test("неверный формат -> invalid_code без записи и без списания лимита", async () => {
    const { t, d, as } = await setup();
    const id = await seedRow(t, d.userId);
    for (const bad of ["12345", "abcdef", "1234567", ""]) {
      expect(await confirm(as, id, bad)).toEqual({ ok: false, code: "invalid_code", attemptsLeft: 5 });
    }
    expect((await getRow(t, id))?.attempts).toBe(0);
    // 30 неверных по формату не расходуют лимит: после них 30 реальных попыток возможны
    for (let i = 0; i < 40; i++) await confirm(as, id, "abc");
    expect((await confirm(as, id, CODE)).ok).toBe(true);
  });

  test("чужая строка и awaiting_install -> not_found, attempts не меняется", async () => {
    const { t, d, as } = await setup();
    const other = await seedDoctorAccount(t, { email: "o@x.kz", twoFactor: "valid", withClinic: true });
    const foreign = await seedRow(t, other.userId);
    expect(await confirm(as, foreign, WRONG)).toEqual({ ok: false, code: "not_found" });
    expect((await getRow(t, foreign))?.attempts).toBe(0);
    const confirmed = await seedRow(t, d.userId, { status: "awaiting_install" });
    expect(await confirm(as, confirmed, CODE)).toEqual({ ok: false, code: "not_found" });
  });

  test("sending: code_sending без списания лимита и attempts (WR-08)", async () => {
    const { t, d, as } = await setup();
    const id = await seedRow(t, d.userId);
    await t.run(async (ctx) => {
      await ctx.db.patch(id, { sendState: "sending" });
    });
    const left = () =>
      t.run(async (ctx) => {
        const r = await rateLimiter.getValue(ctx, "connectCodeAttempt", { key: d.userId });
        return r.value;
      });
    const before = await left();
    expect(await confirm(as, id, CODE)).toEqual({ ok: false, code: "code_sending" });
    expect(await confirm(as, id, WRONG)).toEqual({ ok: false, code: "code_sending" });
    expect(await left()).toBe(before);
    expect((await getRow(t, id))?.attempts).toBe(0);
    // неверный формат при sending: формат проверяется первым
    expect(await confirm(as, id, "12")).toEqual({ ok: false, code: "invalid_code", attemptsLeft: 5 });
    // чужая строка в sending: BOLA раньше нового шага
    const other = await seedDoctorAccount(t, { email: "o@x.kz", twoFactor: "valid", withClinic: true });
    const foreign = await seedRow(t, other.userId);
    await t.run(async (ctx) => {
      await ctx.db.patch(foreign, { sendState: "sending" });
    });
    expect(await confirm(as, foreign, CODE)).toEqual({ ok: false, code: "not_found" });
  });

  test("31-я попытка за час по разным строкам -> rate_limited", async () => {
    const { t, d, as } = await setup();
    for (let i = 0; i < 30; i++) {
      const id = await seedRow(t, d.userId, { phone: `+7701${String(2000000 + i)}` });
      const r = await confirm(as, id, WRONG);
      expect(r.code).toBe("invalid_code");
    }
    const last = await seedRow(t, d.userId, { phone: "+77013000000" });
    expect(await confirm(as, last, WRONG)).toEqual({ ok: false, code: "rate_limited" });
    expect((await getRow(t, last))?.attempts).toBe(0);
  });

  test("шлюз: приложение без doctor-аккаунта получает отказ", async () => {
    const { t, d } = await setup();
    const app = await seedAppUser(t);
    const id = await seedRow(t, d.userId);
    const r = await confirm(asSession(t, app.userId, app.sessionId), id, CODE);
    expect(r.ok).toBe(false);
    expect((await getRow(t, id))?.attempts).toBe(0);
  });

  test("ни ответы, ни аудит не содержат номер и код", async () => {
    const { t, d, as } = await setup();
    await seedPhonePatient(t, PHONE, { verified: true });
    const a = await seedRow(t, d.userId);
    const b = await seedRow(t, d.userId, { phone: "+77019999999" });
    const responses = [
      await confirm(as, b, WRONG),
      await confirm(as, a, CODE),
    ];
    const dump = JSON.stringify([responses, await audits(t)]);
    expect(dump).not.toContain("7011234567");
    expect(dump).not.toContain(CODE);
    expect(dump).not.toContain(WRONG);
  });

  test("смена секрета инвалидирует выданный код: invalid_code, attempts 1", async () => {
    const { t, d, as } = await setup();
    const id = await seedRow(t, d.userId);
    vi.stubEnv("CONNECT_HASH_SECRET", "other-connect-hash-secret-0123456789abcd");
    try {
      const r = await confirm(as, id, CODE);
      expect(r).toMatchObject({ ok: false, code: "invalid_code" });
    } finally {
      vi.unstubAllEnvs();
    }
    expect((await getRow(t, id))?.attempts).toBe(1);
  });

  test("секрет убран: code_expired без throw, attempts не меняется", async () => {
    const { t, d, as } = await setup();
    const id = await seedRow(t, d.userId);
    vi.stubEnv("CONNECT_HASH_SECRET", "");
    try {
      expect(await confirm(as, id, CODE)).toEqual({ ok: false, code: "code_expired" });
    } finally {
      vi.unstubAllEnvs();
    }
    expect((await getRow(t, id))?.attempts).toBe(0);
  });
});
