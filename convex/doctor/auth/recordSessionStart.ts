import logError from "@/lib/utils/logError";
import { authedMutation, writeAudit } from "../gateway";

// Вход по паролю в журнал (D-16). Дедупликация по sessionId: повторный вызов
// в той же сессии строку не пишет.
export default authedMutation({
  name: "doctor/auth/recordSessionStart",
  args: {},
  handler: async (ctx) => {
    try {
      const { userId, sessionId } = ctx.gate;
      const recent = await ctx.db
        .query("auditEvents")
        .withIndex("byActorUserIdAndAt", (q) => q.eq("actorUserId", userId))
        .order("desc")
        .take(20);
      const seen = recent.some(
        (e) => e.event === "password_sign_in" && e.meta?.code === sessionId
      );
      if (!seen) {
        await writeAudit(ctx, {
          event: "password_sign_in",
          actorUserId: userId,
          meta: { code: sessionId },
        });
      }
      return { ok: true as const };
    } catch (error) {
      logError("recordSessionStart error", error);
      throw error;
    }
  },
});
