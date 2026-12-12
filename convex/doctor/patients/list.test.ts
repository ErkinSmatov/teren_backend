import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { anyApi } from "convex/server";
import type { Id } from "../../_generated/dataModel";
import { makeTest } from "../../test.setup";
import { asSession, seedDoctorAccount, seedPatientData } from "../../test.fixtures";

const api = anyApi.doctor.patients;
type T = ReturnType<typeof makeTest>;
type Any = Record<string, unknown>;
type Row = { displayName: string; status: { status: string; reason: { code: string } } };

const NOW = Date.UTC(2026, 5, 10, 12, 0, 0);
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

async function setup(opts: { doctorStatus?: "pending" | "verified" } = {}) {
  const t = makeTest();
  const d = await seedDoctorAccount(t, {
    email: "d@x.kz",
    twoFactor: "valid",
    withClinic: true,
    ...opts,
  });
  return { t, d, as: asSession(t, d.userId, d.sessionId) };
}
const list = async (as: ReturnType<typeof asSession>): Promise<Any> =>
  (await as.mutation(api.list.default as never, {} as never)) as unknown as Any;

async function mkPatient(
  t: T,
  observerId: Id<"users">,
  status: "pending" | "active" | "revoked",
  fields: { name?: string; email?: string; phone?: string } = {}
) {
  return await t.run(async (ctx) => {
    const patientId = await ctx.db.insert("users", fields);
    await ctx.db.insert("observerLinks", {
      observerId,
      patientId,
      status,
      requestedAt: NOW,
      ...(status === "active" ? { confirmedAt: NOW - HOUR } : {}),
    });
    return patientId;
  });
}
const events = (t: T) =>
  t.run(async (ctx) =>
    (await ctx.db.query("auditEvents").collect()).filter((e) => e.event === "patient_list_viewed")
  );

describe("doctor/patients/list", () => {
  test("только активные пациенты своего врача, без почты и телефона", async () => {
    const { t, d, as } = await setup();
    const other = await seedDoctorAccount(t, { email: "o@x.kz" });
    await mkPatient(t, d.userId, "pending");
    await mkPatient(t, d.userId, "revoked");
    await mkPatient(t, other.userId, "active");
    const mine = await mkPatient(t, d.userId, "active", {
      email: "secret@mail.kz",
      phone: "+77010001122",
    });
    const r = await list(as);
    const rows = r.rows as (Row & { patientId: string })[];
    expect(r.ok).toBe(true);
    expect(rows).toHaveLength(1);
    expect(rows[0].patientId).toBe(mine);
    expect(rows[0].displayName).toBe("Пациент №3");
    const json = JSON.stringify(r);
    expect(json).not.toContain("secret@mail.kz");
    expect(json).not.toContain("77010001122");
  });

  test("имя из users.name, статус no_data без записей", async () => {
    const { t, d, as } = await setup();
    await mkPatient(t, d.userId, "active", { name: "Айгерим" });
    const rows = (await list(as)).rows as Row[];
    expect(rows[0].displayName).toBe("Айгерим");
    expect(rows[0].status.status).toBe("no_data");
  });

  test("критичное давление за 24 ч даёт critical с причиной blood_pressure", async () => {
    const { t, d, as } = await setup();
    const p = await mkPatient(t, d.userId, "active");
    await t.run(async (ctx) => {
      await ctx.db.insert("bloodPressureReadings", {
        userId: p,
        systolic: 200,
        diastolic: 125,
        pulse: 80,
        recordedAt: NOW - HOUR,
      });
    });
    const rows = (await list(as)).rows as Row[];
    expect(rows[0].status.status).toBe("critical");
    expect(rows[0].status.reason.code).toBe("blood_pressure");
  });

  test("свежие данные пациента попадают в строку", async () => {
    const { t, d, as } = await setup();
    const p = await mkPatient(t, d.userId, "active");
    await seedPatientData(t, p);
    const rows = (await list(as)).rows as (Row & { lastGlucose: unknown })[];
    expect(rows[0].lastGlucose).not.toBeNull();
  });

  test("дедуп аудита: один вызов в 15 минут, через 15 минут второй; accessLogs пусты", async () => {
    const { t, d, as } = await setup();
    await mkPatient(t, d.userId, "active");
    await list(as);
    await list(as);
    expect(await events(t)).toHaveLength(1);
    expect((await events(t))[0].meta).toMatchObject({ rows: 1 });
    vi.setSystemTime(NOW + 16 * 60 * 1000);
    await list(as);
    expect(await events(t)).toHaveLength(2);
    const logs = await t.run(async (ctx) => ctx.db.query("accessLogs").collect());
    expect(logs).toHaveLength(0);
  });

  test("без данных: прогресс за сегодня нулевой, цели отсутствуют, шаги к цели 8000", async () => {
    const { t, d, as } = await setup();
    await mkPatient(t, d.userId, "active");
    const row = (await list(as)).rows as Any[];
    expect(row[0]).toMatchObject({
      caloriesEaten: 0,
      caloriesGoal: null,
      macros: { protein: 0, fat: 0, carbs: 0 },
      macroGoals: null,
      steps: 0,
      stepsGoal: 8000,
    });
  });

  test("прогресс за сегодня: калории, БЖУ и шаги за сегодня из данных пациента, цели из профиля", async () => {
    const { t, d, as } = await setup();
    const p = await mkPatient(t, d.userId, "active");
    await seedPatientData(t, p);
    const rows = (await list(as)).rows as (Any & {
      macroGoals: { protein: number } | null;
      caloriesGoal: number | null;
    })[];
    expect(rows[0]).toMatchObject({
      caloriesEaten: 300,
      macros: { protein: 20, fat: 10, carbs: 30 },
      steps: 5000,
      stepsGoal: 8000,
    });
    expect(typeof rows[0].caloriesGoal).toBe("number");
    expect(typeof rows[0].macroGoals?.protein).toBe("number");
  });

  test("непроверенный врач получает not_verified значением", async () => {
    const { as } = await setup({ doctorStatus: "pending" });
    expect(await list(as)).toEqual({ ok: false, code: "not_verified" });
  });

  test("201 пациент даёт 200 строк и truncated", async () => {
    const { t, d, as } = await setup();
    await t.run(async (ctx) => {
      for (let i = 0; i < 201; i++) {
        const patientId = await ctx.db.insert("users", {});
        await ctx.db.insert("observerLinks", {
          observerId: d.userId,
          patientId,
          status: "active",
          requestedAt: NOW,
          confirmedAt: NOW - DAY,
        });
      }
    });
    const r = await list(as);
    expect((r.rows as unknown[]).length).toBe(200);
    expect(r.truncated).toBe(true);
  }, 60_000);
});
