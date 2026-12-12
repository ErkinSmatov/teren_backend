import { getAuthUserId } from "@convex-dev/auth/server";
import { mutation } from "../_generated/server";
import { Id } from "../_generated/dataModel";
import { v } from "convex/values";
import logError from "@/lib/utils/logError";
import { scheduleRecalcForTimes } from "../aggregates/scheduleDayRecalc";
import { isGlucoseValueValid } from "@/lib/health/healthRanges";

const createReading = mutation({
  args: {
    value: v.number(),
    unit: v.union(v.literal("mmol/L"), v.literal("mg/dL")),
    context: v.optional(
      v.union(
        v.literal("fasting"),
        v.literal("beforeMeal"),
        v.literal("afterMeal"),
        v.literal("random")
      )
    ),
  },
  handler: async (ctx, args): Promise<Id<"glucoseReadings">> => {
    try {
      const userId = await getAuthUserId(ctx);
      if (userId === null) throw new Error("Unauthorized");
      if (!isGlucoseValueValid(args.value, args.unit)) {
        throw new Error("Invalid glucose value");
      }

      const recordedAt = Date.now();
      const id = await ctx.db.insert("glucoseReadings", {
        userId,
        ...args,
        recordedAt,
        source: "manual",
      });
      await scheduleRecalcForTimes(ctx, userId, [recordedAt]);
      return id;
    } catch (error) {
      logError("glucose createReading error", error);
      throw error;
    }
  },
});

export default createReading;
