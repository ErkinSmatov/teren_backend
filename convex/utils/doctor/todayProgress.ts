import type { Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { localDateKey } from "@/lib/aggregates/dayKey";
import { STEPS_GOAL_PER_DAY } from "@/lib/doctor/goals";

export type Macros = { protein: number; fat: number; carbs: number };

// Прогресс пациента за сегодня для карточки списка (локальные сутки пациента).
// Читает три документа на пациента: дневной агрегат, строку шагов и профиль с целями.
// Агрегат пересчитывается планировщиком с задержкой, поэтому значения могут отставать;
// сырые приёмы пищи в списке не сканируются (бюджет транзакции).
export type TodayProgress = {
  caloriesEaten: number;
  caloriesGoal: number | null;
  macros: Macros;
  macroGoals: Macros | null;
  steps: number;
  stepsGoal: number;
};

export async function loadTodayProgress(
  ctx: QueryCtx | MutationCtx,
  patientId: Id<"users">,
  timezoneOffsetMinutes: number,
  now: number
): Promise<TodayProgress> {
  const today = localDateKey(now, timezoneOffsetMinutes);
  const aggregate = await ctx.db
    .query("dailyAggregates")
    .withIndex("byUserIdAndDate", (q) =>
      q.eq("userId", patientId).eq("date", today)
    )
    .first();
  const movement = await ctx.db
    .query("movementData")
    .withIndex("byUserIdAndDate", (q) =>
      q.eq("userId", patientId).eq("date", today)
    )
    .first();
  const profile = await ctx.db
    .query("profiles")
    .withIndex("byUserId", (q) => q.eq("userId", patientId))
    .first();

  return {
    caloriesEaten: aggregate?.calories ?? 0,
    caloriesGoal: profile?.targets.calories ?? null,
    macros: {
      protein: aggregate?.protein ?? 0,
      fat: aggregate?.fat ?? 0,
      carbs: aggregate?.carbs ?? 0,
    },
    macroGoals: profile
      ? {
          protein: profile.targets.protein,
          fat: profile.targets.fat,
          carbs: profile.targets.carbs,
        }
      : null,
    steps: movement?.steps ?? aggregate?.steps ?? 0,
    stepsGoal: STEPS_GOAL_PER_DAY,
  };
}
