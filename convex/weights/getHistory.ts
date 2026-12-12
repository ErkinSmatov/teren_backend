import { getAuthUserId } from "@convex-dev/auth/server";
import { query } from "../_generated/server";
import logError from "@/lib/utils/logError";

// История своих взвешиваний по возрастанию recordedAt (последние 365).
const getHistory = query({
  args: {},
  handler: async (ctx) => {
    try {
      const userId = await getAuthUserId(ctx);
      if (userId === null) throw new Error("Unauthorized");

      const entries = await ctx.db
        .query("weightEntries")
        .withIndex("byUserIdAndRecordedAt", (q) => q.eq("userId", userId))
        .order("desc")
        .take(365);

      return entries.reverse().map((e) => ({
        _id: e._id,
        weight: e.weight,
        recordedAt: e.recordedAt,
      }));
    } catch (error) {
      logError("weights getHistory error", error);
      throw error;
    }
  },
});

export default getHistory;
