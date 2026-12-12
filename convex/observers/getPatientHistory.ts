import { query } from "../_generated/server";
import { v } from "convex/values";
import logError from "@/lib/utils/logError";
import { localDateKey } from "@/lib/aggregates/dayKey";
import { assertObserverAccess } from "../utils/observerAuth";
import { resolveUserTimezone } from "../aggregates/resolveUserTimezone";

const HISTORY_DAYS = 30;
const dayMs = 24 * 60 * 60 * 1000;

const getPatientHistory = query({
  args: {
    patientId: v.id("users"),
    // Оставлен для совместимости клиентов; границы дня — пояс пациента (D-10).
    timezoneOffsetMinutes: v.number(),
  },
  handler: async (ctx, { patientId }) => {
    try {
      // Единственная проверка авторизации — до любого чтения данных пациента.
      await assertObserverAccess(ctx, patientId);

      const patientOffset = await resolveUserTimezone(ctx, patientId);
      const now = Date.now();
      const todayKey = localDateKey(now, patientOffset);
      const fromKey = localDateKey(
        now - (HISTORY_DAYS - 1) * dayMs,
        patientOffset
      );

      const rows = await ctx.db
        .query("dailyAggregates")
        .withIndex("byUserIdAndDate", (q) =>
          q.eq("userId", patientId).gte("date", fromKey).lte("date", todayKey)
        )
        .order("desc")
        .collect();

      return rows.map((r) => ({
        date: r.date,
        mealsCount: r.mealsCount,
        calories: r.calories,
        steps: r.steps ?? null,
        distanceMeters: r.distanceMeters ?? null,
        glucose: r.glucose ?? null,
        bloodPressure: r.bloodPressure ?? null,
        weight: r.weight ?? null,
      }));
    } catch (error) {
      logError("getPatientHistory error", error);
      throw error;
    }
  },
});

export default getPatientHistory;
