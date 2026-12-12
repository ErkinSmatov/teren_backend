import { internalMutation, type MutationCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { internal } from "../_generated/api";
import { v } from "convex/values";
import logError from "@/lib/utils/logError";

export const PURGE_BATCH = 500;

export type PurgeTarget =
  | "accessLogsAsObserver"
  | "accessLogsAsPatient"
  | "doctorNotesAsPatient"
  | "weightEntries"
  | "dailyAggregates"
  | "aggregateRecalcQueue";

// Удаляет до PURGE_BATCH строк по цели; возвращает число удалённых.
export async function purgeBatch(
  ctx: MutationCtx,
  userId: Id<"users">,
  target: PurgeTarget,
): Promise<number> {
  let rows;
  switch (target) {
    case "accessLogsAsObserver":
      rows = await ctx.db
        .query("accessLogs")
        .withIndex("byObserverId", (q) => q.eq("observerId", userId))
        .take(PURGE_BATCH);
      break;
    case "accessLogsAsPatient":
      rows = await ctx.db
        .query("accessLogs")
        .withIndex("byPatientIdAndAccessedAt", (q) => q.eq("patientId", userId))
        .take(PURGE_BATCH);
      break;
    case "doctorNotesAsPatient":
      rows = await ctx.db
        .query("doctorNotes")
        .withIndex("byPatientIdAndCreatedAt", (q) => q.eq("patientId", userId))
        .take(PURGE_BATCH);
      break;
    case "weightEntries":
      rows = await ctx.db
        .query("weightEntries")
        .withIndex("byUserIdAndRecordedAt", (q) => q.eq("userId", userId))
        .take(PURGE_BATCH);
      break;
    case "dailyAggregates":
      rows = await ctx.db
        .query("dailyAggregates")
        .withIndex("byUserIdAndDate", (q) => q.eq("userId", userId))
        .take(PURGE_BATCH);
      break;
    case "aggregateRecalcQueue":
      rows = await ctx.db
        .query("aggregateRecalcQueue")
        .withIndex("byUserIdAndDate", (q) => q.eq("userId", userId))
        .take(PURGE_BATCH);
      break;
  }

  for (const row of rows) {
    await ctx.db.delete(row._id);
  }
  return rows.length;
}

// D-09: постраничная дочистка больших таблиц пользователя при удалении
// аккаунта (лимит документов на транзакцию). Самопланируется до пустоты.
const purgeUserRows = internalMutation({
  args: {
    userId: v.id("users"),
    target: v.union(
      v.literal("accessLogsAsObserver"),
      v.literal("accessLogsAsPatient"),
      v.literal("doctorNotesAsPatient"),
      v.literal("weightEntries"),
      v.literal("dailyAggregates"),
      v.literal("aggregateRecalcQueue"),
    ),
  },
  handler: async (ctx, { userId, target }) => {
    try {
      const deleted = await purgeBatch(ctx, userId, target);

      if (deleted === PURGE_BATCH) {
        await ctx.scheduler.runAfter(0, internal.users.purgeUserRows.default, {
          userId,
          target,
        });
      }
      return null;
    } catch (error) {
      logError("purgeUserRows error", error);
      return null;
    }
  },
});

export default purgeUserRows;
