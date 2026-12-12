import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { mutation } from "../_generated/server";
import { isValidTimezoneOffset } from "@/lib/aggregates/dayKey";
import logError from "@/lib/utils/logError";

// Фаза 79, решение A1: клиент сообщает пояс, по нему считаются границы дня
// агрегатов. Пишет только собственный профиль (T-79-09).
const syncTimezone = mutation({
  args: { timezoneOffsetMinutes: v.number() },
  handler: async (ctx, { timezoneOffsetMinutes }) => {
    try {
      const userId = await getAuthUserId(ctx);
      if (userId === null) throw new Error("Unauthorized");

      if (!isValidTimezoneOffset(timezoneOffsetMinutes)) {
        throw new Error("Invalid timezone offset");
      }

      const profile = await ctx.db
        .query("profiles")
        .withIndex("byUserId", (q) => q.eq("userId", userId))
        .first();
      if (!profile) throw new Error("Profile not found");

      if (profile.timezoneOffsetMinutes !== timezoneOffsetMinutes) {
        await ctx.db.patch(profile._id, { timezoneOffsetMinutes });
      }
      return null;
    } catch (error) {
      logError("syncTimezone error", error);
      throw error;
    }
  },
});

export default syncTimezone;
