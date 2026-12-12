import { getAuthUserId } from "@convex-dev/auth/server";
import { v } from "convex/values";
import { query } from "../_generated/server";
import { computeStreakFromMealTimes } from "../utils/streakDays";
import { getMealTime } from "@/lib/meals/getMealTime";

/** Сколько дней подряд человек записывал еду. Гостю без входа: 0. */
const getStreak = query({
  args: { timezoneOffsetMinutes: v.optional(v.number()) },
  handler: async (ctx, { timezoneOffsetMinutes = 0 }) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return 0;

    const doneMeals = await ctx.db
      .query("meals")
      .withIndex("byUserIdAndEatenAt", (q) => q.eq("userId", userId))
      .order("desc")
      .filter((q) => q.eq(q.field("status"), "done"))
      .collect();

    return computeStreakFromMealTimes(
      doneMeals.map(getMealTime),
      Date.now(),
      timezoneOffsetMinutes,
    );
  },
});

export default getStreak;
