import { v } from "convex/values";
import { internalMutation } from "../_generated/server";
import { computeDayAggregate } from "@/lib/aggregates/computeDayAggregate";
import { isValidDateKey, localDayRangeFromKey } from "@/lib/aggregates/dayKey";
import logError from "@/lib/utils/logError";
import { resolveUserTimezone } from "./resolveUserTimezone";

const CLEANUP_BATCH = 500;

// D-10: пересчёт строки dailyAggregates за локальный день из исходных данных.
// internalMutation — клиент вызвать не может (T-79-08).
const recalcDay = internalMutation({
  args: { userId: v.id("users"), date: v.string() },
  handler: async (ctx, { userId, date }) => {
    try {
      const queued = await ctx.db
        .query("aggregateRecalcQueue")
        .withIndex("byUserIdAndDate", (q) =>
          q.eq("userId", userId).eq("date", date)
        )
        .collect();
      for (const row of queued) await ctx.db.delete(row._id);

      // Пользователь удалён: ничего не создаём, подчищаем хвосты.
      const user = await ctx.db.get(userId);
      if (user === null) {
        const aggregates = await ctx.db
          .query("dailyAggregates")
          .withIndex("byUserIdAndDate", (q) => q.eq("userId", userId))
          .take(CLEANUP_BATCH);
        for (const row of aggregates) await ctx.db.delete(row._id);
        const queue = await ctx.db
          .query("aggregateRecalcQueue")
          .withIndex("byUserIdAndDate", (q) => q.eq("userId", userId))
          .take(CLEANUP_BATCH);
        for (const row of queue) await ctx.db.delete(row._id);
        return null;
      }

      if (!isValidDateKey(date)) return null;

      const offset = await resolveUserTimezone(ctx, userId);
      const { startUtc, endUtc } = localDayRangeFromKey(date, offset);

      const meals = await ctx.db
        .query("meals")
        .withIndex("byUserIdAndEatenAt", (q) =>
          q.eq("userId", userId).gte("eatenAt", startUtc).lt("eatenAt", endUtc)
        )
        .collect();
      const glucose = await ctx.db
        .query("glucoseReadings")
        .withIndex("byUserIdAndRecordedAt", (q) =>
          q
            .eq("userId", userId)
            .gte("recordedAt", startUtc)
            .lt("recordedAt", endUtc)
        )
        .collect();
      // Строки давления без recordedAt появятся только после бэкфилла.
      const bloodPressure = await ctx.db
        .query("bloodPressureReadings")
        .withIndex("byUserIdAndRecordedAt", (q) =>
          q
            .eq("userId", userId)
            .gte("recordedAt", startUtc)
            .lt("recordedAt", endUtc)
        )
        .collect();
      const movement = await ctx.db
        .query("movementData")
        .withIndex("byUserIdAndDate", (q) =>
          q.eq("userId", userId).eq("date", date)
        )
        .first();
      const weights = await ctx.db
        .query("weightEntries")
        .withIndex("byUserIdAndRecordedAt", (q) =>
          q
            .eq("userId", userId)
            .gte("recordedAt", startUtc)
            .lt("recordedAt", endUtc)
        )
        .collect();

      const values = computeDayAggregate({
        meals,
        glucose,
        bloodPressure,
        movement,
        weights,
      });

      const existing = await ctx.db
        .query("dailyAggregates")
        .withIndex("byUserIdAndDate", (q) =>
          q.eq("userId", userId).eq("date", date)
        )
        .first();

      if (values === null) {
        if (existing) await ctx.db.delete(existing._id);
        return null;
      }

      const doc = {
        userId,
        date,
        timezoneOffsetMinutes: offset,
        ...values,
        updatedAt: Date.now(),
      };
      if (existing) {
        await ctx.db.replace(existing._id, doc);
      } else {
        await ctx.db.insert("dailyAggregates", doc);
      }
      return null;
    } catch (error) {
      // Фоновая задача не должна падать повторно.
      logError("aggregates recalcDay error", error);
      return null;
    }
  },
});

export default recalcDay;
