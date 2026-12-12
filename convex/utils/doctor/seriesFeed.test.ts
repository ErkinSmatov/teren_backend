import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Id } from "../../_generated/dataModel";
import { makeTest } from "../../test.setup";
import { seedPatientData } from "../../test.fixtures";
import { loadMealFeed } from "./mealFeed";
import { loadSeries, SERIES_MAX_POINTS } from "./series";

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

async function mkUser(t: T): Promise<Id<"users">> {
  return await t.run(async (ctx) => ctx.db.insert("users", {}));
}

describe("loadSeries", () => {
  test("7 дней: raw, только последние 7 локальных дней, по возрастанию t", async () => {
    const t = makeTest();
    const p = await mkUser(t);
    await t.run(async (ctx) => {
      await ctx.db.insert("glucoseReadings", {
        userId: p, value: 5.5, unit: "mmol/L", recordedAt: NOW - 2 * HOUR, source: "manual",
      });
      await ctx.db.insert("glucoseReadings", {
        userId: p, value: 14, unit: "mmol/L", recordedAt: NOW - 3 * DAY, source: "manual",
      });
      await ctx.db.insert("glucoseReadings", {
        userId: p, value: 6, unit: "mmol/L", recordedAt: NOW - 10 * DAY, source: "manual",
      });
      await ctx.db.insert("bloodPressureReadings", {
        userId: p, systolic: 150, diastolic: 95, recordedAt: NOW - HOUR,
      });
      await ctx.db.insert("weightEntries", { userId: p, weight: 70, recordedAt: NOW - DAY });
    });
    const s = await t.run(async (ctx) => loadSeries(ctx, p, 7, 0, NOW));
    expect(s.granularity).toBe("raw");
    expect(s.glucose.map((g) => g.status)).toEqual(["critical", "ok"]);
    expect(s.glucose[0].t).toBeLessThan(s.glucose[1].t);
    expect(s.glucose[0].minMmol).toBeNull();
    expect(s.bloodPressure).toHaveLength(1);
    expect(s.bloodPressure[0].status).toBe("warning");
    expect(s.weight).toEqual([{ t: NOW - DAY, kg: 70 }]);
  });

  test("мг/дл отдаётся с корректными mmol и mgdl", async () => {
    const t = makeTest();
    const p = await mkUser(t);
    await t.run(async (ctx) => {
      await ctx.db.insert("glucoseReadings", {
        userId: p, value: 108, unit: "mg/dL", recordedAt: NOW - HOUR, source: "manual",
      });
    });
    const s = await t.run(async (ctx) => loadSeries(ctx, p, 7, 0, NOW));
    expect(s.glucose[0].mmol).toBeCloseTo(6, 5);
    expect(s.glucose[0].mgdl).toBeCloseTo(108, 5);
  });

  test("больше 600 сырых точек сжимаются, критичная не теряется", async () => {
    const t = makeTest();
    const p = await mkUser(t);
    await t.run(async (ctx) => {
      for (let i = 0; i < 700; i++) {
        await ctx.db.insert("glucoseReadings", {
          userId: p,
          value: i === 350 ? 2.5 : 5.5,
          unit: "mmol/L",
          recordedAt: NOW - 6 * DAY + i * 60_000,
          source: "healthkit",
        });
      }
    });
    const s = await t.run(async (ctx) => loadSeries(ctx, p, 7, 0, NOW));
    expect(s.glucose.length).toBeLessThanOrEqual(SERIES_MAX_POINTS);
    expect(s.glucose.some((g) => g.status === "critical")).toBe(true);
    for (let i = 1; i < s.glucose.length; i++) {
      expect(s.glucose[i].t).toBeGreaterThan(s.glucose[i - 1].t);
    }
  });

  test("30 дней: daily, статус глюкозы по худшему из min и max, давление по средним", async () => {
    const t = makeTest();
    const p = await mkUser(t);
    await t.run(async (ctx) => {
      await ctx.db.insert("dailyAggregates", {
        userId: p, date: "2026-06-09", timezoneOffsetMinutes: 0,
        mealsCount: 0, calories: 0, protein: 0, carbs: 0, fat: 0,
        glucose: { unit: "mmol/L", average: 6, min: 2.8, max: 8, count: 5 },
        bloodPressure: {
          count: 2, avgSystolic: 120, avgDiastolic: 80,
          lastSystolic: 120, lastDiastolic: 80, lastRecordedAt: NOW,
        },
        weight: 71,
        updatedAt: NOW,
      });
      await ctx.db.insert("movementData", {
        userId: p, date: "2026-06-09", steps: 5000, activeEnergyKcal: 1, distanceMeters: 1,
      });
    });
    const s = await t.run(async (ctx) => loadSeries(ctx, p, 30, 0, NOW));
    expect(s.granularity).toBe("daily");
    expect(s.glucose).toHaveLength(1);
    expect(s.glucose[0].status).toBe("critical");
    expect(s.glucose[0].t).toBe(Date.UTC(2026, 5, 9, 12));
    expect(s.glucose[0].minMmol).toBeCloseTo(2.8, 5);
    expect(s.bloodPressure[0].status).toBe("ok");
    expect(s.weight).toEqual([{ t: Date.UTC(2026, 5, 9, 12), kg: 71 }]);
    expect(s.steps).toEqual([{ date: "2026-06-09", steps: 5000 }]);
    expect(s.stepsGoal).toBe(8000);
  });

  test("пустые ряды и нормальные зоны", async () => {
    const t = makeTest();
    const p = await mkUser(t);
    const s = await t.run(async (ctx) => loadSeries(ctx, p, 90, 0, NOW));
    expect(s.glucose).toEqual([]);
    expect(s.bloodPressure).toEqual([]);
    expect(s.weight).toEqual([]);
    expect(s.steps).toEqual([]);
    expect(s.ranges.glucoseMmol).toEqual({ min: 3.9, max: 10 });
    expect(s.ranges.glucoseMgdl.min).toBeCloseTo(70.2, 5);
    expect(s.ranges.systolic).toEqual({ min: 100, max: 139 });
    expect(s.ranges.diastolic).toEqual({ min: 60, max: 89 });
  });
});

describe("loadMealFeed", () => {
  const WHITELIST = [
    "calories", "carbs", "eatenAt", "fat", "grams", "mealId", "mealType", "name", "protein",
  ];

  test("только done, белый список ключей, без фото и ингредиентов", async () => {
    const t = makeTest();
    const p = await mkUser(t);
    const seeded = await seedPatientData(t, p);
    const feed = await t.run(async (ctx) => loadMealFeed(ctx, p, 7, 0, NOW));
    expect(feed.days).toHaveLength(1);
    const meals = feed.days.flatMap((d) => d.meals);
    expect(meals).toHaveLength(1);
    expect(Object.keys(meals[0]).sort()).toEqual(WHITELIST);
    expect(meals[0].name).toBe("Тестовое блюдо");
    expect(meals[0].grams).toBe(150);
    const json = JSON.stringify(feed);
    expect(json).not.toContain("photoStorageId");
    expect(json).not.toContain(seeded.photoStorageId);
    expect(json).not.toContain(seeded.mealItemId);
    expect(json).not.toContain("storage");
    expect(json).not.toContain("mealItems");
    expect(feed.targets).not.toBeNull();
  });

  test("pending/processing/error не попадают, пустой день не выводится", async () => {
    const t = makeTest();
    const p = await mkUser(t);
    await t.run(async (ctx) => {
      for (const status of ["pending", "processing", "error", "deleted"] as const) {
        await ctx.db.insert("meals", { userId: p, status, eatenAt: NOW - HOUR });
      }
    });
    const feed = await t.run(async (ctx) => loadMealFeed(ctx, p, 7, 0, NOW));
    expect(feed.days).toEqual([]);
    expect(feed.targets).toBeNull();
  });

  test("группировка по дням: новые сверху, внутри дня по времени; totals из агрегата или суммы", async () => {
    const t = makeTest();
    const p = await mkUser(t);
    const macros = (calories: number) => ({ calories, protein: 1, fat: 2, carbs: 3 });
    await t.run(async (ctx) => {
      await ctx.db.insert("meals", {
        userId: p, status: "done", name: "b", totalMacros: macros(200), eatenAt: Date.UTC(2026, 5, 10, 9),
      });
      await ctx.db.insert("meals", {
        userId: p, status: "done", name: "a", totalMacros: macros(100), eatenAt: Date.UTC(2026, 5, 10, 8),
      });
      await ctx.db.insert("meals", {
        userId: p, status: "done", name: "c", totalMacros: macros(50), eatenAt: Date.UTC(2026, 5, 8, 12),
      });
      await ctx.db.insert("dailyAggregates", {
        userId: p, date: "2026-06-08", timezoneOffsetMinutes: 0,
        mealsCount: 1, calories: 999, protein: 1, carbs: 1, fat: 1, updatedAt: NOW,
      });
    });
    const feed = await t.run(async (ctx) => loadMealFeed(ctx, p, 7, 0, NOW));
    expect(feed.days.map((d) => d.date)).toEqual(["2026-06-10", "2026-06-08"]);
    expect(feed.days[0].meals.map((m) => m.name)).toEqual(["a", "b"]);
    expect(feed.days[0].totals.calories).toBe(300);
    expect(feed.days[1].totals.calories).toBe(999);
    expect(feed.days[0].meals[0].mealType).toBe("breakfast");
    expect(feed.days[0].meals[0].grams).toBeNull();
  });

  test("mealDays приводится к кратному 7 в [7, 90], hasMore при старых блюдах", async () => {
    const t = makeTest();
    const p = await mkUser(t);
    await t.run(async (ctx) => {
      await ctx.db.insert("meals", {
        userId: p, status: "done", name: "old", eatenAt: NOW - 20 * DAY,
      });
    });
    const feeds = await t.run(async (ctx) => [
      await loadMealFeed(ctx, p, 5, 0, NOW),
      await loadMealFeed(ctx, p, 100, 0, NOW),
      await loadMealFeed(ctx, p, 15, 0, NOW),
    ]);
    expect(feeds.map((f) => f.mealDays)).toEqual([7, 90, 14]);
    expect(feeds.map((f) => f.hasMore)).toEqual([true, false, true]);
  });
});
