import type { WithoutSystemFields } from "convex/server";
import type { Doc, Id } from "../../_generated/dataModel";
import { normalizeLinkStatus, type LinkStatus } from "@/lib/observers/linkStatus";
import type { MutationCtx, QueryCtx } from "../../_generated/server";

// Пара может иметь несколько строк из-за исторического check-then-insert.
// Переход применяется только к строкам в исходном статусе (fromStatus), чтобы
// не затирать историю остальных строк (respondedAt/endedBy, на которых держится
// cooldown D-10). Для доступа это безопасно: шлюз смотрит на любую active-строку,
// а revoke/ответ меняют именно строки в статусе active/pending.
export async function loadPairLinks(
  ctx: QueryCtx,
  observerId: Id<"users">,
  patientId: Id<"users">,
): Promise<Doc<"observerLinks">[]> {
  return await ctx.db
    .query("observerLinks")
    .withIndex("byObserverAndPatient", (q) =>
      q.eq("observerId", observerId).eq("patientId", patientId),
    )
    .collect();
}

export async function patchPairLinks(
  ctx: MutationCtx,
  links: Doc<"observerLinks">[],
  patch: Partial<WithoutSystemFields<Doc<"observerLinks">>>,
  fromStatus: LinkStatus,
): Promise<void> {
  for (const link of links) {
    if (normalizeLinkStatus(link.status) !== fromStatus) continue;
    await ctx.db.patch(link._id, patch);
  }
}
