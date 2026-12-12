import { v } from "convex/values";
import logError from "@/lib/utils/logError";
import { authedMutation, writeAudit } from "../gateway";
import { TWO_FACTOR_TTL_MS } from "../../utils/totp";
import { attemptTotp } from "../../utils/totpAttempt";

type VerifyResult =
  | { ok: true }
  | { ok: false; code: "not_enrolled" | "session_expired" | "invalid_code" | "locked"; retryAfterMs?: number };

// Второй фактор при каждом входе: 2FA привязан к authSessionId, TTL 12 ч не
// продлевается (D-07).
export default authedMutation({
  name: "verifyTotp",
  args: { code: v.string() },
  handler: async (ctx, args): Promise<VerifyResult> => {
    try {
      const { userId, sessionId } = ctx.gate;
      const row = await ctx.db
        .query("doctorTotp")
        .withIndex("byUserId", (q) => q.eq("userId", userId))
        .first();
      if (row?.confirmedAt === undefined) return { ok: false, code: "not_enrolled" };
      const now = Date.now();
      const existing = await ctx.db
        .query("doctorSessions")
        .withIndex("bySessionId", (q) => q.eq("sessionId", sessionId))
        .first();
      if (existing) {
        return existing.expiresAt > now ? { ok: true } : { ok: false, code: "session_expired" };
      }
      const res = await attemptTotp(ctx, userId, row, args.code);
      if (!res.ok) return res;
      await ctx.db.insert("doctorSessions", {
        sessionId,
        userId,
        verifiedAt: now,
        expiresAt: now + TWO_FACTOR_TTL_MS,
      });
      await writeAudit(ctx, { event: "totp_verified", actorUserId: userId });
      return { ok: true };
    } catch (error) {
      logError("verifyTotp error", error);
      throw error;
    }
  },
});
