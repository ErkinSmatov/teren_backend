import { getAuthUserId } from "@convex-dev/auth/server";
import { mutation } from "../_generated/server";
import { Id } from "../_generated/dataModel";
import { v } from "convex/values";
import logError from "@/lib/utils/logError";
import { isBloodPressureValid } from "@/lib/health/healthRanges";
import { resolveRecordedAt } from "../utils/resolveRecordedAt";
import { scheduleRecalcForTimes } from "../aggregates/scheduleDayRecalc";

const createReading = mutation({
  args: {
    systolic: v.number(),
    diastolic: v.number(),
    pulse: v.optional(v.number()),
    recordedAt: v.optional(v.number()),
  },
  handler: async (ctx, args): Promise<Id<"bloodPressureReadings">> => {
    try {
      const userId = await getAuthUserId(ctx);
      if (userId === null) throw new Error("Unauthorized");
      if (
        !isBloodPressureValid({
          systolic: args.systolic,
          diastolic: args.diastolic,
          pulse: args.pulse,
        })
      ) {
        throw new Error("Invalid blood pressure value");
      }

      // D-04/D-05: время проверяется до insert; старые клиенты без аргумента
      // получают серверное now.
      const recordedAt = resolveRecordedAt(args.recordedAt, Date.now());

      const id = await ctx.db.insert("bloodPressureReadings", {
        userId,
        systolic: args.systolic,
        diastolic: args.diastolic,
        pulse: args.pulse,
        recordedAt,
      });
      await scheduleRecalcForTimes(ctx, userId, [recordedAt]);
      return id;
    } catch (error) {
      logError("bloodPressure createReading error", error);
      throw error;
    }
  },
});

export default createReading;
