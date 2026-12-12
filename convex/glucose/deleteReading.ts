import { getAuthUserId } from "@convex-dev/auth/server";
import { mutation } from "../_generated/server";
import { v } from "convex/values";
import logError from "@/lib/utils/logError";
import { scheduleRecalcForTimes } from "../aggregates/scheduleDayRecalc";

const deleteReading = mutation({
  args: { readingId: v.id("glucoseReadings") },
  handler: async (ctx, { readingId }) => {
    try {
      const userId = await getAuthUserId(ctx);
      if (userId === null) throw new Error("Unauthorized");

      const reading = await ctx.db.get(readingId);
      if (!reading) return;
      if (reading.userId !== userId) throw new Error("Forbidden");

      const { recordedAt } = reading;
      await ctx.db.delete(readingId);
      await scheduleRecalcForTimes(ctx, userId, [recordedAt]);
    } catch (error) {
      logError("deleteReading error", error);
      throw error;
    }
  },
});

export default deleteReading;
