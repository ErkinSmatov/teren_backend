import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { makeTest } from "../../test.setup";
import { seedDoctorAccount, seedPatientData } from "../../test.fixtures";
import { localDateKey } from "@/lib/aggregates/dayKey";
import { computePatientStatus } from "@/lib/doctor/trafficLight";
import { loadDoctorPatients } from "./doctorLinks";
import { loadProfileView } from "./profileView";
import { LIST_RAW_BUDGET, loadStatusInputs, type RawBudget } from "./statusInputs";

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

type T = ReturnType<typeof makeTest>;
type LinkStatus = "pending" | "active" | "revoked";

async function mkUser(t: T): Promise<Id<"users">> {
  return await t.run(async (ctx) => ctx.db.insert("users", {}));
}

async function mkLink(
  t: T,
  observerId: Id<"users">,
  patientId: Id<"users">,
  status: LinkStatus
) {
  await t.run(async (ctx) => {
    await ctx.db.insert("observerLinks", {
      observerId,
      patientId,
      status,
      requestedAt: NOW,
      ...(status === "active" ? { confirmedAt: NOW - HOUR } : {}),
    });
  });
}

describe("loadDoctorPatients", () => {
  test("в результате только активный пациент, номер учитывает все связи", async () => {
    const t = makeTest();
    const doctor = await seedDoctorAccount(t, { email: "d@x.kz" });
    const [p1, p2, p3] = [await mkUser(t), await mkUser(t), await mkUser(t)];
    await mkLink(t, doctor.userId, p1, "revoked");
    await mkLink(t, doctor.userId, p2, "active");
    await mkLink(t, doctor.userId, p3, "pending");

    const result = await t.run(async (ctx) => loadDoctorPatients(ctx, doctor.userId));
    expect(result).toEqual([{ patientId: p2, ordinal: 2, linkedAt: NOW - HOUR }]);
  });

  test("пациент с revoked и более новой active связью присутствует один раз", async () => {
    const t = makeTest();
    const doctor = await seedDoctorAccount(t, { email: "d@x.kz" });
    const p1 = await mkUser(t);
    await mkLink(t, doctor.userId, p1, "revoked");
    await mkLink(t, doctor.userId, p1, "active");

    const result = await t.run(async (ctx) => loadDoctorPatients(ctx, doctor.userId));
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ patientId: p1, ordinal: 1 });
  });

  test("чужие связи не попадают", async () => {
    const t = makeTest();
    const doctor = await seedDoctorAccount(t, { email: "d@x.kz" });
    const other = await seedDoctorAccount(t, { email: "o@x.kz" });
    const mine = await mkUser(t);
    const theirs = await mkUser(t);
    await mkLink(t, other.userId, theirs, "active");
    await mkLink(t, doctor.userId, mine, "active");

    const result = await t.run(async (ctx) => loadDoctorPatients(ctx, doctor.userId));
    expect(result.map((r) => r.patientId)).toEqual([mine]);
    expect(result[0].ordinal).toBe(1);
  });
});

describe("loadProfileView", () => {
  test("профиль без email и phone, цель шагов 8000", async () => {
    const t = makeTest();
    const patientId = await t.run(async (ctx) =>
      ctx.db.insert("users", { name: "Анна", email: "a@b.kz", phone: "+7000" })
    );
    await seedPatientData(t, patientId);

    const view = await t.run(async (ctx) => loadProfileView(ctx, patientId, NOW));
    expect(view.name).toBe("Анна");
    expect(view.sex).toBe("female");
    expect(view.heightCm).toBe(170);
    expect(view.age).toBe(36);
    expect(view.goalTrack).toBe("glucometer");
    expect(view.weightKg).toBeCloseTo(70.1, 5);
    expect(view.targets).not.toBeNull();
    expect(view.stepsGoal).toBe(8000);
    const keys = Object.keys(view);
    expect(keys).not.toContain("email");
    expect(keys).not.toContain("phone");
  });

  test("незаполненные поля дают null", async () => {
    const t = makeTest();
    const patientId = await mkUser(t);
    const view = await t.run(async (ctx) => loadProfileView(ctx, patientId, NOW));
    expect(view.name).toBeUndefined();
    expect(view).toMatchObject({
      age: null,
      sex: null,
      heightCm: null,
      weightKg: null,
      goalTrack: null,
      targets: null,
      stepsGoal: 8000,
    });
  });
});

async function insertAggregate(
  ctx: MutationCtx,
  userId: Id<"users">,
  min: number,
  max: number
) {
  await ctx.db.insert("dailyAggregates", {
    userId,
    date: localDateKey(NOW, 0),
    timezoneOffsetMinutes: 0,
    mealsCount: 0,
    calories: 0,
    protein: 0,
    carbs: 0,
    fat: 0,
    glucose: { unit: "mmol/L", average: (min + max) / 2, min, max, count: 288 },
    updatedAt: NOW,
  });
}

async function insertCgm(
  ctx: MutationCtx,
  userId: Id<"users">,
  count: number,
  valueAt: (i: number) => number
) {
  for (let i = 0; i < count; i++) {
    await ctx.db.insert("glucoseReadings", {
      userId,
      value: valueAt(i),
      unit: "mmol/L",
      recordedAt: NOW - 5 * 60_000 * (i + 1),
      source: "healthkit",
    });
  }
}

describe("loadStatusInputs", () => {
  test("lastRecordAt: удалённые блюда и нулевые шаги не считаются записью", async () => {
    const t = makeTest();
    const patientId = await mkUser(t);
    await t.run(async (ctx) => {
      await ctx.db.insert("meals", {
        userId: patientId,
        status: "deleted",
        name: "x",
        confirmedItems: [],
        eatenAt: NOW - HOUR,
      } as never);
      await ctx.db.insert("movementData", {
        userId: patientId,
        date: localDateKey(NOW, 0),
        steps: 0,
        activeEnergyKcal: 0,
        distanceMeters: 0,
      });
    });
    const empty = await t.run(async (ctx) =>
      loadStatusInputs(ctx, patientId, NOW, { remaining: 100 })
    );
    expect(empty.lastRecordAt).toBeUndefined();

    await t.run(async (ctx) => {
      await ctx.db.insert("weightEntries", {
        userId: patientId,
        weight: 70,
        recordedAt: NOW - 2 * DAY,
      });
      await ctx.db.insert("movementData", {
        userId: patientId,
        date: localDateKey(NOW - DAY, 0),
        steps: 500,
        activeEnergyKcal: 0,
        distanceMeters: 0,
      });
    });
    const withData = await t.run(async (ctx) =>
      loadStatusInputs(ctx, patientId, NOW, { remaining: 100 })
    );
    // конец вчерашнего локального дня позже веса двухдневной давности
    expect(withData.lastRecordAt).toBe(Date.UTC(2026, 5, 10, 0, 0, 0));
  });

  test("агрегат в норме: сырые замеры не читаются, остаётся только lastGlucose", async () => {
    const t = makeTest();
    const patientId = await mkUser(t);
    await t.run(async (ctx) => {
      await insertAggregate(ctx, patientId, 4.5, 8);
      await insertCgm(ctx, patientId, 288, () => 6);
    });
    const budget: RawBudget = { remaining: 1000 };
    const inputs = await t.run(async (ctx) =>
      loadStatusInputs(ctx, patientId, NOW, budget)
    );
    expect(budget.remaining).toBe(1000);
    expect(inputs.glucose).toHaveLength(1);
    expect(inputs.lastGlucose?.value).toBe(6);
    expect(inputs.approximate).toBe(false);
  });

  test("агрегат вне нормы: читаются сырые замеры окна, бюджет уменьшается", async () => {
    const t = makeTest();
    const patientId = await mkUser(t);
    await t.run(async (ctx) => {
      await insertAggregate(ctx, patientId, 5, 15);
      await insertCgm(ctx, patientId, 100, (i) => (i === 50 ? 15 : 6));
    });
    const budget: RawBudget = { remaining: 1000 };
    const inputs = await t.run(async (ctx) =>
      loadStatusInputs(ctx, patientId, NOW, budget)
    );
    expect(budget.remaining).toBe(900);
    expect(inputs.glucose).toHaveLength(100);
    expect(inputs.approximate).toBe(false);
  });

  test("бюджет исчерпан: оценка по min/max агрегата, approximate, критичный остаётся критичным", async () => {
    const t = makeTest();
    const patientId = await mkUser(t);
    await t.run(async (ctx) => {
      await insertAggregate(ctx, patientId, 5, 15);
      await insertCgm(ctx, patientId, 100, (i) => (i === 50 ? 15 : 6));
    });
    const budget: RawBudget = { remaining: 0 };
    const inputs = await t.run(async (ctx) =>
      loadStatusInputs(ctx, patientId, NOW, budget)
    );
    expect(inputs.approximate).toBe(true);
    expect(budget.remaining).toBe(0);
    const status = computePatientStatus({
      now: NOW,
      lastRecordAt: inputs.lastRecordAt,
      glucose: inputs.glucose,
      bloodPressure: inputs.bloodPressure,
    });
    expect(status.status).toBe("critical");
  });

  test("давление: сырые замеры окна с потолком", async () => {
    const t = makeTest();
    const patientId = await mkUser(t);
    await t.run(async (ctx) => {
      for (let i = 0; i < 60; i++) {
        await ctx.db.insert("bloodPressureReadings", {
          userId: patientId,
          systolic: 120,
          diastolic: 80,
          recordedAt: NOW - (i + 1) * 60_000,
        });
      }
    });
    const inputs = await t.run(async (ctx) =>
      loadStatusInputs(ctx, patientId, NOW, { remaining: 100 })
    );
    expect(inputs.bloodPressure).toHaveLength(50);
    expect(inputs.lastBloodPressure?.recordedAt).toBe(NOW - 60_000);
  });

  test("нагрузка: 50 пациентов по 288 замеров CGM в норме и 10 с гипергликемией", async () => {
    const t = makeTest();
    const normal: Id<"users">[] = [];
    const hyper: Id<"users">[] = [];
    for (let i = 0; i < 60; i++) {
      const isHyper = i >= 50;
      const userId = await mkUser(t);
      await t.run(async (ctx) => {
        await insertAggregate(ctx, userId, isHyper ? 6 : 4.5, isHyper ? 16 : 8);
        await insertCgm(ctx, userId, 288, (k) => (isHyper ? (k % 2 ? 16 : 7) : 6));
      });
      (isHyper ? hyper : normal).push(userId);
    }

    const budget: RawBudget = { remaining: LIST_RAW_BUDGET };
    const statuses = await t.run(async (ctx) => {
      const out: [Id<"users">, string][] = [];
      for (const id of [...normal, ...hyper]) {
        const inputs = await loadStatusInputs(ctx, id, NOW, budget);
        out.push([
          id,
          computePatientStatus({
            now: NOW,
            lastRecordAt: inputs.lastRecordAt,
            glucose: inputs.glucose,
            bloodPressure: inputs.bloodPressure,
          }).status,
        ]);
      }
      return out;
    });
    const statusMap = new Map(statuses);

    expect(statusMap.size).toBe(60);
    expect(LIST_RAW_BUDGET - budget.remaining).toBeLessThanOrEqual(LIST_RAW_BUDGET);
    expect(budget.remaining).toBeGreaterThanOrEqual(0);
    // нормальные пациенты сырые замеры не читали; у гипергликемиков самый
    // старый замер (ровно now - 24 ч) лежит вне полуоткрытого окна: 287 из 288
    expect(LIST_RAW_BUDGET - budget.remaining).toBe(10 * 287);
    for (const id of normal) expect(statusMap.get(id)).toBe("ok");
    for (const id of hyper) expect(statusMap.get(id)).not.toBe("ok");
  }, 120_000);
});
