import logError from "@/lib/utils/logError";
import { authedMutation, writeAudit } from "../gateway";

// Выход (D-16): запись в журнал и отзыв 2FA этой сессии. Вызывается до
// signOut (Pitfall 9).
export default authedMutation({
  name: "doctor/auth/recordSignOut",
  args: {},
  handler: async (ctx) => {
    try {
      const { userId, sessionId } = ctx.gate;
      await writeAudit(ctx, { event: "sign_out", actorUserId: userId });
      const rows = await ctx.db
        .query("doctorSessions")
        .withIndex("bySessionId", (q) => q.eq("sessionId", sessionId))
        .collect();
      for (const row of rows) await ctx.db.delete(row._id);
      return { ok: true as const };
    } catch (error) {
      logError("recordSignOut error", error);
      throw error;
    }
  },
});
