import type { Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { localDateKey, localDayRangeFromKey } from "@/lib/aggregates/dayKey";
import { STEPS_GOAL_PER_DAY } from "@/lib/doctor/goals";
import {
  BP_NORMAL,
  DAY_MS,
  GLUCOSE_MGDL_PER_MMOL,
  GLUCOSE_NORMAL_MMOL,
  classifyBloodPressure,
  classifyGlucose,
  toMmol,
  worstLevel,
  type Level,
} from "@/lib/doctor/trafficLight";

export type PeriodDays = 7 | 30 | 90;

export type GlucosePoint = {
  t: number;
  mmol: number;
  mgdl: number;
  minMmol: number | null;
  maxMmol: number | null;
  status: Level;
};
export type BpPoint = {
  t: number;
  systolic: number;
  diastolic: number;
  status: Level;
};
export type Series = {
  periodDays: PeriodDays;
  granularity: "raw" | "daily";
  glucose: GlucosePoint[];
  bloodPressure: BpPoint[];
  weight: { t: number; kg: number }[];
  steps: { date: string; steps: number }[];
  stepsGoal: number;
  ranges: {
    glucoseMmol: { min: number; max: number };
    glucoseMgdl: { min: number; max: number };
    systolic: { min: number; max: number };
    diastolic: { min: number; max: number };
  };
};

export const SERIES_MAX_POINTS = 600;
export const GLUCOSE_SERIES_CAP = 2_500;
export const BP_SERIES_CAP = 500;
export const WEIGHT_SERIES_CAP = 500;

const HALF_DAY_MS = DAY_MS / 2;

function round(value: number, digits: number): number {
  const k = 10 ** digits;
  return Math.round(value * k) / k;
}

function glucosePoint(
  t: number,
  mmol: number,
  minMmol: number | null,
  maxMmol: number | null,
  status: Level
): GlucosePoint {
  return {
    t,
    mmol: round(mmol, 2),
    mgdl: round(mmol * GLUCOSE_MGDL_PER_MMOL, 1),
    minMmol: minMmol === null ? null : round(minMmol, 2),
    maxMmol: maxMmol === null ? null : round(maxMmol, 2),
    status,
  };
}

// Равные интервалы времени между первой и последней точкой; статус группы -
// худший из её значений, чтобы критичный замер не терялся при сжатии.
function downsampleGlucose(
  points: GlucosePoint[],
  maxPoints: number
): GlucosePoint[] {
  if (points.length <= maxPoints) return points;
  const first = points[0].t;
  const last = points[points.length - 1].t;
  const width = (last - first) / maxPoints || 1;
  const groups = new Map<number, GlucosePoint[]>();
  for (const p of points) {
    const idx = Math.min(maxPoints - 1, Math.floor((p.t - first) / width));
    const group = groups.get(idx);
    if (group) group.push(p);
    else groups.set(idx, [p]);
  }
  const result: GlucosePoint[] = [];
  for (const idx of [...groups.keys()].sort((a, b) => a - b)) {
    const group = groups.get(idx);
    if (!group) continue;
    let sumT = 0;
    let sumMmol = 0;
    let min = Infinity;
    let max = -Infinity;
    let status: Level = "ok";
    for (const p of group) {
      sumT += p.t;
      sumMmol += p.mmol;
      min = Math.min(min, p.minMmol ?? p.mmol);
      max = Math.max(max, p.maxMmol ?? p.mmol);
      status = worstLevel(status, p.status);
    }
    result.push(
      glucosePoint(
        Math.round(sumT / group.length),
        sumMmol / group.length,
        min,
        max,
        status
      )
    );
  }
  return result;
}

export async function loadSeries(
  ctx: QueryCtx | MutationCtx,
  patientId: Id<"users">,
  periodDays: PeriodDays,
  timezoneOffsetMinutes: number,
  now: number
): Promise<Series> {
  const todayKey = localDateKey(now, timezoneOffsetMinutes);
  const fromKey = localDateKey(
    now - (periodDays - 1) * DAY_MS,
    timezoneOffsetMinutes
  );
  const fromMs = localDayRangeFromKey(fromKey, timezoneOffsetMinutes).startUtc;
  const toMs = localDayRangeFromKey(todayKey, timezoneOffsetMinutes).endUtc;
  const granularity = periodDays === 7 ? "raw" : "daily";
  const noonOf = (date: string) =>
    localDayRangeFromKey(date, timezoneOffsetMinutes).startUtc + HALF_DAY_MS;

  let glucose: GlucosePoint[] = [];
  let bloodPressure: BpPoint[] = [];
  let weight: { t: number; kg: number }[] = [];

  if (granularity === "raw") {
    const glucoseRows = await ctx.db
      .query("glucoseReadings")
      .withIndex("byUserIdAndRecordedAt", (q) =>
        q.eq("userId", patientId).gte("recordedAt", fromMs).lt("recordedAt", toMs)
      )
      .order("desc")
      .take(GLUCOSE_SERIES_CAP);
    glucose = downsampleGlucose(
      glucoseRows
        .map((r) =>
          glucosePoint(
            r.recordedAt,
            toMmol(r.value, r.unit),
            null,
            null,
            classifyGlucose(r.value, r.unit)
          )
        )
        .sort((a, b) => a.t - b.t),
      SERIES_MAX_POINTS
    );

    const bpRows = await ctx.db
      .query("bloodPressureReadings")
      .withIndex("byUserIdAndRecordedAt", (q) =>
        q.eq("userId", patientId).gte("recordedAt", fromMs).lt("recordedAt", toMs)
      )
      .order("desc")
      .take(BP_SERIES_CAP);
    bloodPressure = bpRows
      .map((r) => ({
        t: r.recordedAt,
        systolic: r.systolic,
        diastolic: r.diastolic,
        status: classifyBloodPressure(r.systolic, r.diastolic),
      }))
      .sort((a, b) => a.t - b.t);

    const weightRows = await ctx.db
      .query("weightEntries")
      .withIndex("byUserIdAndRecordedAt", (q) =>
        q.eq("userId", patientId).gte("recordedAt", fromMs).lt("recordedAt", toMs)
      )
      .order("desc")
      .take(WEIGHT_SERIES_CAP);
    weight = weightRows
      .map((r) => ({ t: r.recordedAt, kg: r.weight }))
      .sort((a, b) => a.t - b.t);
  } else {
    const aggregates = await ctx.db
      .query("dailyAggregates")
      .withIndex("byUserIdAndDate", (q) =>
        q.eq("userId", patientId).gte("date", fromKey).lte("date", todayKey)
      )
      .order("asc")
      .take(periodDays + 1);
    for (const row of aggregates) {
      const t = noonOf(row.date);
      if (row.glucose) {
        const g = row.glucose;
        glucose.push(
          glucosePoint(
            t,
            toMmol(g.average, g.unit),
            toMmol(g.min, g.unit),
            toMmol(g.max, g.unit),
            worstLevel(
              classifyGlucose(g.min, g.unit),
              classifyGlucose(g.max, g.unit)
            )
          )
        );
      }
      if (row.bloodPressure) {
        const b = row.bloodPressure;
        bloodPressure.push({
          t,
          systolic: round(b.avgSystolic, 1),
          diastolic: round(b.avgDiastolic, 1),
          status: classifyBloodPressure(b.avgSystolic, b.avgDiastolic),
        });
      }
      if (row.weight !== undefined) {
        weight.push({ t, kg: row.weight });
      }
    }
  }

  const movementRows = await ctx.db
    .query("movementData")
    .withIndex("byUserIdAndDate", (q) =>
      q.eq("userId", patientId).gte("date", fromKey).lte("date", todayKey)
    )
    .order("asc")
    .take(periodDays + 1);
  const steps = movementRows.map((r) => ({ date: r.date, steps: r.steps }));

  return {
    periodDays,
    granularity,
    glucose,
    bloodPressure,
    weight,
    steps,
    stepsGoal: STEPS_GOAL_PER_DAY,
    ranges: {
      glucoseMmol: {
        min: GLUCOSE_NORMAL_MMOL.min,
        max: GLUCOSE_NORMAL_MMOL.max,
      },
      glucoseMgdl: {
        min: round(GLUCOSE_NORMAL_MMOL.min * GLUCOSE_MGDL_PER_MMOL, 1),
        max: round(GLUCOSE_NORMAL_MMOL.max * GLUCOSE_MGDL_PER_MMOL, 1),
      },
      systolic: { min: BP_NORMAL.systolic.min, max: BP_NORMAL.systolic.max },
      diastolic: { min: BP_NORMAL.diastolic.min, max: BP_NORMAL.diastolic.max },
    },
  };
}
