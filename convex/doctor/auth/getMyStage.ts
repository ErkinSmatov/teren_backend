import { authedQuery } from "../gateway";

type Stage =
  | "needs_profile"
  | "needs_totp_setup"
  | "needs_totp"
  | "session_expired"
  | "ready";

// Стадия входа для серверной маршрутизации TerenDesk (D-05, Pitfall 8).
// Read-only: отказ возвращается без аудита.
export default authedQuery({
  name: "doctor/auth/getMyStage",
  args: {},
  handler: async (ctx) => {
    const { userId, sessionId, doctor, isPlatformAdmin } = ctx.gate;
    const status = doctor?.status ?? null;
    const result = (stage: Stage) => ({
      ok: true as const,
      stage,
      status,
      isPlatformAdmin,
    });
    if (!isPlatformAdmin && doctor === null) return result("needs_profile");
    const totp = await ctx.db
      .query("doctorTotp")
      .withIndex("byUserId", (q) => q.eq("userId", userId))
      .first();
    if (totp?.confirmedAt === undefined) return result("needs_totp_setup");
    const ds = await ctx.db
      .query("doctorSessions")
      .withIndex("bySessionId", (q) => q.eq("sessionId", sessionId))
      .first();
    if (ds === null) return result("needs_totp");
    if (ds.expiresAt <= Date.now()) return result("session_expired");
    return result("ready");
  },
});
