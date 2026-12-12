import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { anyApi } from "convex/server";
import type { Id } from "../_generated/dataModel";
import { internal } from "../_generated/api";
import { makeTest } from "../test.setup";
import { asSession, seedDoctorAccount, seedPhonePatient } from "../test.fixtures";
import { rateLimiter } from "../rateLimit";
import { phoneLimiterKey } from "./utils/codeHash";

// T-81-10-03, T-81-10-04: полный номер и коды не должны попадать в ответы,
// аудит, аргументы расписания, строки phoneConnections и ключи лимитеров.
// Ключ connectPhoneSend — HMAC с серверным секретом: проверяется стойкость,
// а не только отсутствие подстрок.
//
// Строки компонента rate-limiter (rateLimits: name, key, value, ts, shard):
// convex-test 0.0.41 не даёт читать таблицы компонента (runInComponent нет),
// поэтому используем способ (б): vi.spyOn на limit, check и getValue
// экземпляра rateLimiter и сканируем все options (в том числе key).
const api = anyApi.doctor.connect;
type T = ReturnType<typeof makeTest>;
type Sess = ReturnType<typeof asSession>;
type Any = Record<string, unknown>;
const m = async (as: Sess, ref: unknown, args: Any): Promise<Any> =>
  (await as.mutation(ref as never, args as never)) as unknown as Any;
const q = async (as: Sess, ref: unknown, args: Any): Promise<Any> =>
  (await as.query(ref as never, args as never)) as unknown as Any;

const NOW = new Date("2026-11-26T10:00:00Z").getTime();
const E164 = "+77019998877";
const RAW = "8 701 999 88 77";
const NEEDLES = ["7019998877", "9998877"];

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.stubEnv("TWILIO_ACCOUNT_SID", "ACtest");
  vi.stubEnv("TWILIO_AUTH_TOKEN", "token");
  vi.stubEnv("TWILIO_VERIFY_SERVICE_SID", "VAtest");
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function expectClean(label: string, value: unknown, needles: string[]) {
  const s = JSON.stringify(value);
  for (const n of needles) {
    expect(s.includes(n), `${label} содержит ${n}`).toBe(false);
  }
}

// Перехват вызовов rateLimiter: (name, options) без ctx.
function spyRateLimiter() {
  const calls: { method: string; name: unknown; options: unknown }[] = [];
  for (const method of ["limit", "check", "getValue"] as const) {
    const original = rateLimiter[method].bind(rateLimiter) as (...a: unknown[]) => unknown;
    vi.spyOn(rateLimiter, method).mockImplementation(((...a: unknown[]) => {
      calls.push({ method, name: a[1], options: a[2] });
      return original(...a);
    }) as never);
  }
  return calls;
}

const dump = async (t: T) =>
  await t.run(async (ctx) => ({
    audit: await ctx.db.query("auditEvents").collect(),
    scheduled: await ctx.db.system.query("_scheduled_functions").collect(),
    connections: await ctx.db.query("phoneConnections").collect(),
  }));

describe("PII: номер и коды", () => {
  test("путь А: номер и код не утекают ни в одну наблюдаемую поверхность", async () => {
    const limiterCalls = spyRateLimiter();
    const t = makeTest();
    const d = await seedDoctorAccount(t, { email: "d@x.kz", twoFactor: "valid", withClinic: true });
    const as = asSession(t, d.userId, d.sessionId);

    let code = "";
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockImplementation((_url, init) => {
        const c = (init as { body: URLSearchParams }).body.get("CustomCode");
        if (c) code = c;
        return Promise.resolve(new Response("{}", { status: 201 }));
      }),
    );

    const start = await m(as, api.startPhone.default, { country: "KZ", phone: RAW });
    expect(start.ok).toBe(true);
    const connectionId = start.connectionId as Id<"phoneConnections">;
    expectClean("startPhone", start, NEEDLES);

    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(code).toMatch(/^\d{6}$/);
    const needles = [...NEEDLES, code];

    expectClean("getConnection(sent)", await q(as, api.getConnection.default, { connectionId }), needles);

    const confirm = await m(as, api.confirmPhone.default, { connectionId, code });
    expect(confirm).toEqual({ ok: true, status: "awaiting_install" });
    expectClean("confirmPhone", confirm, needles);

    expectClean("listPending", await q(as, api.listPending.default, {}), needles);
    expectClean("getConnection(install)", await q(as, api.getConnection.default, { connectionId }), needles);

    const patient = await seedPhonePatient(t, E164, { verified: true, pushToken: true });
    const claim = await t.mutation(internal.connect.claimByPhone.default, { userId: patient.userId });
    expect(claim).toEqual({ claimed: 1 });
    expectClean("claimByPhone", claim, needles);
    expectClean("listPending(pending)", await q(as, api.listPending.default, {}), needles);

    const link = await t.run(async (ctx) => await ctx.db.query("observerLinks").first());
    expect(link?.status).toBe("pending");
    await asSession(t, patient.userId, patient.sessionId).mutation(
      anyApi.observers.respondToRequest.default as never,
      { linkId: link?._id, decision: "accept" } as never,
    );
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const all = await dump(t);
    expectClean("auditEvents", all.audit, needles);
    expectClean("_scheduled_functions", all.scheduled, needles);
    expectClean("phoneConnections", all.connections, needles);
    // Строк с этим номером не осталось: конвертация и accept их очистили.
    expect(all.connections.filter((c) => c.phone !== undefined)).toHaveLength(0);

    // Лимитеры: ни одно имя, ни один key, ни один config не содержат номер и код.
    expect(limiterCalls.length).toBeGreaterThan(0);
    expectClean("rateLimiter options", limiterCalls, needles);
    const send = limiterCalls.filter((c) => c.name === "connectPhoneSend");
    expect(send.length).toBeGreaterThan(0);
    const expectedKey = await phoneLimiterKey(E164);
    expect(expectedKey).not.toBeNull();
    const oldKey = Array.from(
      new Uint8Array(
        await crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode(`connect:${E164}`),
        ),
      ),
    )
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    // Подмена секрета: ключ обязан от него зависеть (T-81-10-04).
    vi.stubEnv(
      "CONNECT_HASH_SECRET",
      "другой-секрет-для-теста-стойкости-0123456789",
    );
    const otherSecretKey = await phoneLimiterKey(E164);
    vi.unstubAllEnvs();
    for (const c of send) {
      const key = (c.options as { key?: string }).key;
      expect(key).toBe(expectedKey);
      // (1) формат HMAC-SHA-256 hex
      expect(key).toMatch(/^[0-9a-f]{64}$/);
      // (2) не старый неподсоленный SHA-256
      expect(key).not.toBe(oldKey);
      // (3) зависит от серверного секрета
      expect(otherSecretKey).not.toBeNull();
      expect(key).not.toBe(otherSecretKey);
    }
  });

  test("путь Б: код пациента не попадает в аудит и расписание", async () => {
    const t = makeTest();
    const d = await seedDoctorAccount(t, { email: "d@x.kz", twoFactor: "valid", withClinic: true });
    const as = asSession(t, d.userId, d.sessionId);
    await seedPhonePatient(t, E164, { verified: true, observerCode: "54321" });

    const res = await m(as, api.redeemPatientCode.default, { code: "54321" });
    expect(res).toEqual({ ok: true, status: "pending" });
    expectClean("redeemPatientCode", res, ["54321", ...NEEDLES]);

    const all = await dump(t);
    expectClean("auditEvents", all.audit, ["54321", ...NEEDLES]);
    expectClean("_scheduled_functions", all.scheduled, ["54321", ...NEEDLES]);
    expectClean("phoneConnections", all.connections, ["54321", ...NEEDLES]);
  });
});
