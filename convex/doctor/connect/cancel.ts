import { v } from "convex/values";
import {
  normalizeLinkStatus,
  pickEffectiveLink,
  resolveTransition,
} from "@/lib/observers/linkStatus";
import type { Id } from "../../_generated/dataModel";
import { loadPairLinks, patchPairLinks } from "../../observers/utils/pairLinks";
import { verifiedDoctorMutation, writeAudit } from "../gateway";

// Отмена своего неподтверждённого подключения (D-11). Ожидающее по номеру
// удаляется вместе с номером (D-08), отправленный запрос становится revoked.
// Чужая или несуществующая строка даёт одинаковый not_found (BOLA).
export default verifiedDoctorMutation({
  name: "doctor/connect/cancel",
  args: { connectionId: v.id("phoneConnections") },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.connectionId);
    if (row === null || row.doctorUserId !== ctx.gate.userId) {
      return { ok: false as const, code: "not_found" as const };
    }

    const now = Date.now();
    let targetUserId: Id<"users"> | undefined;
    if (row.status === "awaiting_patient" && row.linkId) {
      const link = await ctx.db.get(row.linkId);
      if (link && link.observerId === row.doctorUserId) {
        targetUserId = link.patientId;
        const pairLinks = await loadPairLinks(ctx, row.doctorUserId, link.patientId);
        const effective = pickEffectiveLink(pairLinks) ?? link;
        const result = resolveTransition({
          current: normalizeLinkStatus(effective.status),
          action: "cancel",
          actor: "observer",
          now,
        });
        if (result.kind === "apply") {
          await patchPairLinks(
            ctx,
            pairLinks,
            { status: "revoked", endedBy: "observer", respondedAt: now },
            "pending",
          );
        }
      }
    }

    await ctx.db.delete(row._id);
    await writeAudit(ctx, {
      event: "connect_cancelled",
      actorUserId: ctx.gate.userId,
      targetUserId,
      meta: { fn: "doctor/connect/cancel", fromStatus: row.status },
    });
    return { ok: true as const };
  },
});
