import { mutation } from "../_generated/server";
import { v } from "convex/values";
import { assertObserverAccess } from "../utils/observerAuth";
import { accessSectionValidator } from "../tables/accessLogs";
import { ACCESS_SECTIONS, shouldLogAccess } from "@/lib/observers/accessLog";
import logError from "@/lib/utils/logError";

// Фаза 79, D-06/D-07: журнал доступа наблюдателя к данным пациента.
// В запись попадают только id, раздел и время — без значений данных.
const logAccess = mutation({
  args: {
    patientId: v.id("users"),
    sections: v.array(accessSectionValidator),
  },
  handler: async (ctx, { patientId, sections }): Promise<{ logged: number }> => {
    try {
      // Единственная проверка авторизации — до любого чтения/записи.
      // observerId только из сессии (D-07).
      const observerId = await assertObserverAccess(ctx, patientId);

      if (sections.length === 0 || sections.length > ACCESS_SECTIONS.length) {
        throw new Error("Invalid sections");
      }

      const now = Date.now();
      let logged = 0;
      for (const section of new Set(sections)) {
        const last = await ctx.db
          .query("accessLogs")
          .withIndex("byObserverIdAndPatientIdAndSectionAndAccessedAt", (q) =>
            q
              .eq("observerId", observerId)
              .eq("patientId", patientId)
              .eq("section", section)
          )
          .order("desc")
          .first();

        if (shouldLogAccess(last?.accessedAt, now)) {
          await ctx.db.insert("accessLogs", {
            observerId,
            patientId,
            section,
            accessedAt: now,
          });
          logged += 1;
        }
      }
      return { logged };
    } catch (error) {
      logError("logAccess error", error);
      throw error;
    }
  },
});

export default logAccess;
