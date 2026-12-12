import { internalMutation } from "../_generated/server";
import { internal } from "../_generated/api";
import logError from "@/lib/utils/logError";
import { EXPIRED_DISPLAY_MS } from "./utils/lifecycle";

const BATCH_SIZE = 200;

// Сроки (D-08, R-3): awaiting_code живёт 1 сутки и удаляется; awaiting_install
// живёт 30 дней от подтверждения, затем номер удаляется и строка 7 дней
// показывается как «Истекло»; awaiting_patient истекает вместе со связью
// (страховка, если хук expirePendingLinks не сработал); expired удаляется
// через 7 дней показа.
const expirePhoneConnections = internalMutation({
  args: {},
  handler: async (ctx) => {
    try {
      const now = Date.now();
      let hasMore = false;

      const due = (status: "awaiting_code" | "awaiting_install" | "awaiting_patient" | "expired") =>
        ctx.db
          .query("phoneConnections")
          .withIndex("byStatusAndExpiresAt", (q) =>
            q.eq("status", status).lt("expiresAt", now)
          )
          .take(BATCH_SIZE);

      // Неподтверждённые кодом строки удаляются.
      const codes = await due("awaiting_code");
      for (const row of codes) await ctx.db.delete(row._id);
      if (codes.length === BATCH_SIZE) hasMore = true;

      // Номер удаляется, строка показывается как «Истекло» ещё 7 дней.
      for (const status of ["awaiting_install", "awaiting_patient"] as const) {
        const rows = await due(status);
        for (const row of rows) {
          await ctx.db.patch(row._id, {
            status: "expired",
            phone: undefined,
            codeHash: undefined,
            codeExpiresAt: undefined,
            expiresAt: now + EXPIRED_DISPLAY_MS,
          });
        }
        if (rows.length === BATCH_SIZE) hasMore = true;
      }

      // Строки «Истекло» после 7 дней показа удаляются.
      const expired = await due("expired");
      for (const row of expired) await ctx.db.delete(row._id);
      if (expired.length === BATCH_SIZE) hasMore = true;

      if (hasMore) {
        await ctx.scheduler.runAfter(
          0,
          internal.connect.expirePhoneConnections.default,
          {}
        );
      }
      return null;
    } catch (error) {
      // Cron не должен падать повторно.
      logError("expirePhoneConnections error", error);
      return null;
    }
  },
});

export default expirePhoneConnections;
