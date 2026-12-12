// Фото и ингредиенты врачу не отдаются никогда (82/D-04, D-05); любые новые
// поля - только явным добавлением в белый список.
import type { Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { localDateKey, localDayRangeFromKey } from "@/lib/aggregates/dayKey";
import { getMealTime } from "@/lib/meals/getMealTime";
import { mealTypeFor, type MealType } from "@/lib/doctor/mealType";
import { DAY_MS } from "@/lib/doctor/trafficLight";

export type FeedMeal = {
  mealId: Id<"meals">;
  eatenAt: number;
  mealType: MealType;
  name: string | null;
  grams: number | null;
  calories: number;
  protein: number;
  fat: number;
  carbs: number;
};
type Macros = { calories: number; protein: number; fat: number; carbs: number };
export type MealDay = { date: string; totals: Macros; meals: FeedMeal[] };

export const MEAL_FEED_MAX_DAYS = 90;
export const MEALS_FEED_CAP = 600;

export function normalizeMealDays(mealDays: number): number {
  if (!Number.isFinite(mealDays)) return 7;
  const weeks = Math.floor(mealDays / 7) * 7;
  return Math.min(MEAL_FEED_MAX_DAYS, Math.max(7, weeks));
}

export async function loadMealFeed(
  ctx: QueryCtx | MutationCtx,
  patientId: Id<"users">,
  mealDays: number,
  timezoneOffsetMinutes: number,
  now: number
): Promise<{
  days: MealDay[];
  targets: Macros | null;
  hasMore: boolean;
  mealDays: number;
}> {
  const days = normalizeMealDays(mealDays);
  const todayKey = localDateKey(now, timezoneOffsetMinutes);
  const fromKey = localDateKey(now - (days - 1) * DAY_MS, timezoneOffsetMinutes);
  const fromMs = localDayRangeFromKey(fromKey, timezoneOffsetMinutes).startUtc;
  const toMs = localDayRangeFromKey(todayKey, timezoneOffsetMinutes).endUtc;

  const rows = await ctx.db
    .query("meals")
    .withIndex("byUserIdAndEatenAt", (q) =>
      q.eq("userId", patientId).gte("eatenAt", fromMs).lt("eatenAt", toMs)
    )
    .order("desc")
    .filter((q) => q.eq(q.field("status"), "done"))
    .take(MEALS_FEED_CAP + 1);
  const truncated = rows.length > MEALS_FEED_CAP;

  const older = await ctx.db
    .query("meals")
    .withIndex("byUserIdAndEatenAt", (q) =>
      q.eq("userId", patientId).lt("eatenAt", fromMs)
    )
    .order("desc")
    .filter((q) => q.eq(q.field("status"), "done"))
    .first();

  const byDate = new Map<string, FeedMeal[]>();
  for (const row of rows.slice(0, MEALS_FEED_CAP)) {
    const eatenAt = getMealTime(row);
    const date = localDateKey(eatenAt, timezoneOffsetMinutes);
    const items = row.confirmedItems ?? [];
    const meal: FeedMeal = {
      mealId: row._id,
      eatenAt,
      mealType: mealTypeFor(eatenAt, timezoneOffsetMinutes),
      name: row.name ?? null,
      grams: items.length > 0 ? items.reduce((sum, i) => sum + i.grams, 0) : null,
      calories: row.totalMacros?.calories ?? 0,
      protein: row.totalMacros?.protein ?? 0,
      fat: row.totalMacros?.fat ?? 0,
      carbs: row.totalMacros?.carbs ?? 0,
    };
    const list = byDate.get(date);
    if (list) list.push(meal);
    else byDate.set(date, [meal]);
  }

  const aggregates = await ctx.db
    .query("dailyAggregates")
    .withIndex("byUserIdAndDate", (q) =>
      q.eq("userId", patientId).gte("date", fromKey).lte("date", todayKey)
    )
    .take(days + 1);
  const aggByDate = new Map(aggregates.map((a) => [a.date, a]));

  const result: MealDay[] = Array.from(byDate.entries())
    .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
    .map(([date, dayMeals]) => {
      const meals = dayMeals.sort((a, b) => a.eatenAt - b.eatenAt);
      const agg = aggByDate.get(date);
      const totals: Macros = agg
        ? {
            calories: agg.calories,
            protein: agg.protein,
            fat: agg.fat,
            carbs: agg.carbs,
          }
        : meals.reduce<Macros>(
            (acc, m) => ({
              calories: acc.calories + m.calories,
              protein: acc.protein + m.protein,
              fat: acc.fat + m.fat,
              carbs: acc.carbs + m.carbs,
            }),
            { calories: 0, protein: 0, fat: 0, carbs: 0 }
          );
      return { date, totals, meals };
    });

  const profile = await ctx.db
    .query("profiles")
    .withIndex("byUserId", (q) => q.eq("userId", patientId))
    .first();
  const targets = profile
    ? {
        calories: profile.targets.calories,
        protein: profile.targets.protein,
        fat: profile.targets.fat,
        carbs: profile.targets.carbs,
      }
    : null;

  return { days: result, targets, hasMore: truncated || older !== null, mealDays: days };
}
