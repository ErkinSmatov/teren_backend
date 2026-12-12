import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { writeAudit } from "../doctor/gateway";
import { rateLimiter } from "../rateLimit";
import { matchTotpStep } from "./totp";
import { decryptTotpSecret } from "./totpCrypto";

export type TotpAttempt =
  | { ok: true }
  | { ok: false; code: "invalid_code" | "locked"; retryAfterMs?: number };

// Общий порядок проверки кода (confirm и verify): check до проверки, limit только
// при неверном коде, никакого throw после списания лимита (Pitfall 1).
// Код, секрет и URI в аудит и лог не попадают.
export async function attemptTotp(
  ctx: MutationCtx,
  userId: Id<"users">,
  row: Doc<"doctorTotp">,
  code: string
): Promise<TotpAttempt> {
  const pre = await rateLimiter.check(ctx, "doctorTotpFail", { key: userId });
  if (!pre.ok) {
    await writeAudit(ctx, { event: "totp_locked", actorUserId: userId });
    return { ok: false, code: "locked", retryAfterMs: pre.retryAfter };
  }
  const secret = await decryptTotpSecret(userId, row);
  const step = matchTotpStep(secret, code, Date.now(), row.lastUsedStep);
  if (step === null) {
    const res = await rateLimiter.limit(ctx, "doctorTotpFail", { key: userId });
    await writeAudit(ctx, { event: "totp_failed", actorUserId: userId });
    if (!res.ok) {
      await writeAudit(ctx, { event: "totp_locked", actorUserId: userId });
      return { ok: false, code: "locked", retryAfterMs: res.retryAfter };
    }
    return { ok: false, code: "invalid_code" };
  }
  await ctx.db.patch(row._id, { lastUsedStep: step });
  return { ok: true };
}
