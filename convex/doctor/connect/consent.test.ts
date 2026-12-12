import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { anyApi } from "convex/server";
import type { Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { internal } from "../../_generated/api";
import { makeTest } from "../../test.setup";
import { asSession, seedDoctorAccount, seedPhonePatient } from "../../test.fixtures";
import { accessPatient, resolveGate } from "../gateway";

// T-81-10-02, INVITE-05: ни один путь подключения не создаёт active,
// доступ к данным пациента открывается только после accept пациента.
const api = anyApi.doctor.connect;
type T = ReturnType<typeof makeTest>;
type Sess = ReturnType<typeof asSession>;
type Any = Record<string, unknown>;
const m = async (as: Sess, ref: unknown, args: Any): Promise<Any> =>
  (await as.mutation(ref as never, args as never)) as unknown as Any;

const NOW = new Date("2026-11-26T10:00:00Z").getTime();
const PHONE = "+77011234567";
const RAW_PHONE = "8 701 123 45 67";
const PATIENT_CODE = "54321";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.stubEnv("TWILIO_ACCOUNT_SID", "ACtest");
  vi.stubEnv("TWILIO_AUTH_TOKEN", "token");
  vi.stubEnv("TWILIO_VERIFY_SERVICE_SID", "VAtest");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function setup() {
  const t = makeTest();
  const d = await seedDoctorAccount(t, { email: "d@x.kz", twoFactor: "valid", withClinic: true });
  return { t, d, as: asSession(t, d.userId, d.sessionId) };
}

// startPhone + отправка кода через заглушку fetch; возвращает перехваченный код.
async function startAndSend(t: T, as: Sess): Promise<{ connectionId: Id<"phoneConnections">; code: string }> {
  let code = "";
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>().mockImplementation((_url, init) => {
      code = (init as { body: URLSearchParams }).body.get("CustomCode") ?? "";
      return Promise.resolve(new Response("{}", { status: 201 }));
    }),
  );
  const r = await m(as, api.startPhone.default, { country: "KZ", phone: RAW_PHONE });
  expect(r.ok).toBe(true);
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(code).toMatch(/^\d{6}$/);
  return { connectionId: r.connectionId as Id<"phoneConnections">, code };
}

const links = (t: T) => t.run(async (ctx) => await ctx.db.query("observerLinks").collect());
const noActive = async (t: T) => {
  const all = await links(t);
  expect(all.filter((l) => l.status === "active")).toHaveLength(0);
  return all;
};

// accessPatient от имени врача по всем секциям доступа.
const SECTIONS = ["meals", "glucose", "bloodPressure", "steps", "weight", "history"] as const;
async function access(as: Sess, patientId: Id<"users">, section: (typeof SECTIONS)[number] = "meals") {
  return await as.run(async (ctx) => {
    const g = await resolveGate(ctx, "verifiedDoctor");
    if (!g.ok) return { gate: g.code };
    return await accessPatient(ctx as unknown as MutationCtx, g.gate, patientId, section);
  });
}

describe("согласие пациента (INVITE-05)", () => {
  test("путь А: код + существующий пациент -> pending, нет active, accessPatient denied, после accept ok", async () => {
    const { t, d, as } = await setup();
    const p = await seedPhonePatient(t, PHONE, { verified: true, pushToken: true });
    const { connectionId, code } = await startAndSend(t, as);

    const r = await m(as, api.confirmPhone.default, { connectionId, code });
    expect(r).toEqual({ ok: true, status: "awaiting_patient" });

    const all = await noActive(t);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ observerId: d.userId, patientId: p.userId, status: "pending" });
    expect(await access(as, p.userId)).toEqual({ ok: false, code: "no_active_link" });

    // Явное согласие пациента открывает доступ (LINK-01, LINK-02).
    await asSession(t, p.userId, p.sessionId).mutation(
      anyApi.observers.respondToRequest.default as never,
      { linkId: all[0]._id, decision: "accept" } as never,
    );
    expect((await links(t))[0].status).toBe("active");
    expect(await access(as, p.userId)).toEqual({ ok: true });
  });

  test("путь А: пациента нет, затем вход пациента и claimByPhone -> pending, нет active, accessPatient denied", async () => {
    const { t, as } = await setup();
    const { connectionId, code } = await startAndSend(t, as);

    expect(await m(as, api.confirmPhone.default, { connectionId, code })).toEqual({
      ok: true,
      status: "awaiting_install",
    });
    expect(await links(t)).toHaveLength(0);

    const p = await seedPhonePatient(t, PHONE, { verified: true });
    expect(await t.mutation(internal.connect.claimByPhone.default, { userId: p.userId })).toEqual({
      claimed: 1,
    });

    const all = await noActive(t);
    expect(all).toHaveLength(1);
    expect(all[0].status).toBe("pending");
    expect(await access(as, p.userId)).toEqual({ ok: false, code: "no_active_link" });
  });

  test("путь Б: redeemPatientCode -> pending, нет active, accessPatient denied", async () => {
    const { t, as } = await setup();
    const p = await seedPhonePatient(t, PHONE, { verified: true, observerCode: PATIENT_CODE });

    expect(await m(as, api.redeemPatientCode.default, { code: PATIENT_CODE })).toEqual({
      ok: true,
      status: "pending",
    });

    const all = await noActive(t);
    expect(all).toHaveLength(1);
    expect(all[0].status).toBe("pending");
    for (const section of SECTIONS) {
      expect(await access(as, p.userId, section)).toEqual({ ok: false, code: "no_active_link" });
    }
  });

  test("отказ accessPatient оставляет accessLogs с outcome denied", async () => {
    const { t, as } = await setup();
    const p = await seedPhonePatient(t, PHONE, { verified: true, observerCode: PATIENT_CODE });
    await m(as, api.redeemPatientCode.default, { code: PATIENT_CODE });
    await access(as, p.userId);
    const logs = await t.run(async (ctx) => await ctx.db.query("accessLogs").collect());
    expect(logs).toHaveLength(1);
    expect(logs[0].outcome).toBe("denied");
  });
});
