import { v } from "convex/values";
import logError from "@/lib/utils/logError";
import { authedMutation, writeAudit } from "../gateway";
import { TWO_FACTOR_TTL_MS } from "../../utils/totp";
import { attemptTotp } from "../../utils/totpAttempt";

type ConfirmResult =
  | { ok: true }
  | { ok: false; code: "not_enrolled" | "already_enrolled" | "invalid_code" | "locked"; retryAfterMs?: number };

// Подтверждение настройки первым кодом: сразу создаёт 2FA-сессию (D-05).
export default authedMutation({
  name: "confirmTotpEnrollment",
  args: { code: v.string() },
  handler: async (ctx, args): Promise<ConfirmResult> => {
    try {
      const { userId, sessionId } = ctx.gate;
      const row = await ctx.db
        .query("doctorTotp")
        .withIndex("byUserId", (q) => q.eq("userId", userId))
        .first();
      if (row === null) return { ok: false, code: "not_enrolled" };
      if (row.confirmedAt !== undefined) return { ok: false, code: "already_enrolled" };
      const res = await attemptTotp(ctx, userId, row, args.code);
      if (!res.ok) return res;
      const now = Date.now();
      await ctx.db.patch(row._id, { confirmedAt: now });
      await ctx.db.insert("doctorSessions", {
        sessionId,
        userId,
        verifiedAt: now,
        expiresAt: now + TWO_FACTOR_TTL_MS,
      });
      await writeAudit(ctx, { event: "totp_enrolled", actorUserId: userId });
      return { ok: true };
    } catch (error) {
      logError("confirmTotpEnrollment error", error);
      throw error;
    }
  },
});
