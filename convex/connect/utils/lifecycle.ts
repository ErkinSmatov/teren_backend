import type { MutationCtx } from "../../_generated/server";
import type { Id } from "../../_generated/dataModel";
import logError from "../../../lib/utils/logError";

// Срок показа строки «Истекло» у врача (D-08).
export const EXPIRED_DISPLAY_MS = 7 * 24 * 60 * 60 * 1000;

// Строки phoneConnections следуют за статусом связи (Pitfall 9, INVITE-04).
// resolved (ответ пациента, отмена) -> строка удаляется вместе с маской;
// expired -> полный номер удаляется, строка живёт 7 дней только с маской.
// Не бросает: сбой очистки не должен ломать переход статуса связи.
export async function closeConnectionsForLinks(
  ctx: MutationCtx,
  linkIds: Id<"observerLinks">[],
  outcome: "resolved" | "expired",
  now: number,
): Promise<void> {
  try {
    for (const linkId of linkIds) {
      const rows = await ctx.db
        .query("phoneConnections")
        .withIndex("byLinkId", (q) => q.eq("linkId", linkId))
        .collect();
      for (const row of rows) {
        if (outcome === "resolved") {
          await ctx.db.delete(row._id);
        } else {
          await ctx.db.patch(row._id, {
            status: "expired",
            phone: undefined,
            codeHash: undefined,
            codeExpiresAt: undefined,
            expiresAt: now + EXPIRED_DISPLAY_MS,
          });
        }
      }
    }
  } catch (error) {
    logError("closeConnectionsForLinks error", error);
  }
}
