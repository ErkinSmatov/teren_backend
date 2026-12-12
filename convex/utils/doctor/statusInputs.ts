import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { resolveUserTimezone } from "../../aggregates/resolveUserTimezone";
import { localDateKey, localDayRangeFromKey } from "@/lib/aggregates/dayKey";
import { getMealTime } from "@/lib/meals/getMealTime";
import {
  classifyGlucose,
  EVAL_WINDOW_MS,
  NO_DATA_DAYS,
  type BpSample,
  type GlucoseSample,
} from "@/lib/doctor/trafficLight";

// Лимит Convex: 32 000 просканированных документов на транзакцию. Бюджет сырых
// замеров глюкозы на весь список 15 000 оставляет запас под остальные чтения.
export const LIST_RAW_BUDGET = 15_000;
const GLUCOSE_24H_CAP = 400;
const BP_24H_CAP = 50;
const MEALS_LOOKUP = 10;
const MOVEMENT_LOOKUP = NO_DATA_DAYS + 4;

export type RawBudget = { remaining: number };

export type StatusInputs = {
  timezoneOffsetMinutes: number;
  lastRecordAt: number | undefined;
  glucose: GlucoseSample[];
  bloodPressure: BpSample[];
  lastGlucose: GlucoseSample | null;
  lastBloodPressure: BpSample | null;
  approximate: boolean;
};

type GlucoseAggregate = NonNullable<Doc<"dailyAggregates">["glucose"]>;

function maxOf(values: (number | undefined)[]): number | undefined {
  let best: number | undefined;
  for (const v of values) {
    if (v !== undefined && (best === undefined || v > best)) best = v;
  }
  return best;
}

export async function loadStatusInputs(
  ctx: QueryCtx | MutationCtx,
  patientId: Id<"users">,
  now: number,
  budget: RawBudget
): Promise<StatusInputs> {
  const tz = await resolveUserTimezone(ctx, patientId);
  const from = now - EVAL_WINDOW_MS;
  const inWindow = (t: number) => t > from && t <= now;

  // --- Последние записи пяти источников (индекс desc, не позже now) ---
  const meals = await ctx.db
    .query("meals")
    .withIndex("byUserIdAndEatenAt", (q) =>
      q.eq("userId", patientId).lte("eatenAt", now)
    )
    .order("desc")
    .take(MEALS_LOOKUP);
  const lastMeal = meals.find((m) => m.status === "done");
  const lastMealAt = lastMeal ? getMealTime(lastMeal) : undefined;

  const lastGlucoseRow = await ctx.db
    .query("glucoseReadings")
    .withIndex("byUserIdAndRecordedAt", (q) =>
      q.eq("userId", patientId).lte("recordedAt", now)
    )
    .order("desc")
    .first();
  const lastBpRow = await ctx.db
    .query("bloodPressureReadings")
    .withIndex("byUserIdAndRecordedAt", (q) =>
      q.eq("userId", patientId).lte("recordedAt", now)
    )
    .order("desc")
    .first();
  const lastWeightRow = await ctx.db
    .query("weightEntries")
    .withIndex("byUserIdAndRecordedAt", (q) =>
      q.eq("userId", patientId).lte("recordedAt", now)
    )
    .order("desc")
    .first();

  // Правило 82-01: строка шагов считается записью только при steps > 0
  // (синхронизация часов с нулём шагов маскирует отсутствие данных).
  // Момент записи: конец локального дня строки, не позже now.
  const movementRows = await ctx.db
    .query("movementData")
    .withIndex("byUserIdAndDate", (q) => q.eq("userId", patientId))
    .order("desc")
    .take(MOVEMENT_LOOKUP);
  const stepsRow = movementRows.find((r) => r.steps > 0);
  const stepsAt = stepsRow
    ? Math.min(localDayRangeFromKey(stepsRow.date, tz).endUtc, now)
    : undefined;

  const lastRecordAt = maxOf([
    lastMealAt,
    lastGlucoseRow?.recordedAt,
    lastBpRow?.recordedAt,
    lastWeightRow?.recordedAt,
    stepsAt,
  ]);

  const lastGlucose: GlucoseSample | null = lastGlucoseRow
    ? {
        value: lastGlucoseRow.value,
        unit: lastGlucoseRow.unit,
        recordedAt: lastGlucoseRow.recordedAt,
      }
    : null;
  const lastBloodPressure: BpSample | null = lastBpRow
    ? {
        systolic: lastBpRow.systolic,
        diastolic: lastBpRow.diastolic,
        recordedAt: lastBpRow.recordedAt,
      }
    : null;

  // --- Давление: сырые замеры окна с потолком ---
  const bpRows = await ctx.db
    .query("bloodPressureReadings")
    .withIndex("byUserIdAndRecordedAt", (q) =>
      q.eq("userId", patientId).gt("recordedAt", from).lte("recordedAt", now)
    )
    .order("desc")
    .take(BP_24H_CAP);
  const bloodPressure: BpSample[] = bpRows.map((r) => ({
    systolic: r.systolic,
    diastolic: r.diastolic,
    recordedAt: r.recordedAt,
  }));

  // --- Глюкоза: префильтр по дневным агрегатам ---
  // Агрегат пересчитывается планировщиком с небольшой задержкой, поэтому
  // lastGlucose всегда добавляется из сырых данных, а не из агрегата.
  const dayKeys = [...new Set([localDateKey(from + 1, tz), localDateKey(now, tz)])];
  const aggregates: { glucose: GlucoseAggregate; dayEnd: number }[] = [];
  for (const date of dayKeys) {
    const row = await ctx.db
      .query("dailyAggregates")
      .withIndex("byUserIdAndDate", (q) =>
        q.eq("userId", patientId).eq("date", date)
      )
      .first();
    if (row?.glucose) {
      aggregates.push({
        glucose: row.glucose,
        dayEnd: localDayRangeFromKey(date, tz).endUtc,
      });
    }
  }
  const abnormal = aggregates.some(
    (a) =>
      classifyGlucose(a.glucose.min, a.glucose.unit) !== "ok" ||
      classifyGlucose(a.glucose.max, a.glucose.unit) !== "ok"
  );

  // Образцы из min/max агрегатов: время внутри окна (конец дня, не позже now).
  const aggregateSamples = (): GlucoseSample[] => {
    const samples: GlucoseSample[] = [];
    for (const a of aggregates) {
      const at = Math.min(Math.max(a.dayEnd, from + 1), now);
      samples.push({ value: a.glucose.min, unit: a.glucose.unit, recordedAt: at });
      samples.push({ value: a.glucose.max, unit: a.glucose.unit, recordedAt: at });
    }
    return samples;
  };

  let glucose: GlucoseSample[] = [];
  let approximate = false;

  if (abnormal) {
    const limit = Math.min(GLUCOSE_24H_CAP, budget.remaining);
    if (limit <= 0) {
      glucose = aggregateSamples();
      approximate = true;
    } else {
      const rows = await ctx.db
        .query("glucoseReadings")
        .withIndex("byUserIdAndRecordedAt", (q) =>
          q.eq("userId", patientId).gt("recordedAt", from).lte("recordedAt", now)
        )
        .order("desc")
        .take(limit);
      budget.remaining -= rows.length;
      glucose = rows.map((r) => ({
        value: r.value,
        unit: r.unit,
        recordedAt: r.recordedAt,
      }));
      if (rows.length === limit) {
        // Выборка упёрлась в потолок: более старые замеры окна не прочитаны,
        // критичное значение дня подстраховываем агрегатом.
        glucose = glucose.concat(aggregateSamples());
        approximate = true;
      }
    }
  }

  if (lastGlucose && inWindow(lastGlucose.recordedAt)) {
    const known = glucose.some(
      (s) =>
        s.recordedAt === lastGlucose.recordedAt &&
        s.value === lastGlucose.value &&
        s.unit === lastGlucose.unit
    );
    if (!known) glucose = glucose.concat(lastGlucose);
  }

  return {
    timezoneOffsetMinutes: tz,
    lastRecordAt,
    glucose,
    bloodPressure,
    lastGlucose,
    lastBloodPressure,
    approximate,
  };
}
