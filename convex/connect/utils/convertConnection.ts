import type { MutationCtx } from "../../_generated/server";
import type { Doc, Id } from "../../_generated/dataModel";
import { writeAudit } from "../../doctor/gateway";
import { requestObservation } from "../../observers/utils/requestObservation";
import { PENDING_EXPIRY_MS } from "../../../lib/observers/linkStatus";

// Конвертация подтверждённого подключения в запрос наблюдения (D-06, D-07).
// Идёт только через requestObservation (pending), согласие даёт пациент.
// Полный номер и хеш кода удаляются. Не бросает.
export async function convertConnection(
  ctx: MutationCtx,
  row: Doc<"phoneConnections">,
  patientId: Id<"users">,
  now: number,
): Promise<"awaiting_patient" | "already_connected" | "unavailable"> {
  // WR-04: строка живёт до 30 дней, врача могли отклонить или лишить клиники;
  // запрос от него пациенту не создаём. Условие совпадает с шлюзом verifiedDoctor.
  // Причину пациенту не раскрываем: ни запроса, ни push, ни аудита.
  const doctor = await ctx.db
    .query("doctors")
    .withIndex("byUserId", (q) => q.eq("userId", row.doctorUserId))
    .first();
  if (
    doctor?.status !== "verified" ||
    doctor.clinicId === undefined ||
    doctor.clinicRole === undefined
  ) {
    await ctx.db.delete(row._id);
    return "unavailable";
  }

  const result = await requestObservation(ctx, {
    observerId: row.doctorUserId,
    patientId,
    now,
  });

  if (
    result.kind === "created" ||
    (result.kind === "existing" && result.status === "pending")
  ) {
    await ctx.db.patch(row._id, {
      status: "awaiting_patient",
      linkId: result.linkId,
      phone: undefined,
      codeHash: undefined,
      codeExpiresAt: undefined,
      expiresAt: now + PENDING_EXPIRY_MS,
    });
    if (result.kind === "created") {
      await writeAudit(ctx, {
        event: "connect_link_created",
        actorUserId: row.doctorUserId,
        targetUserId: patientId,
      });
    }
    return "awaiting_patient";
  }

  await ctx.db.delete(row._id);
  return result.kind === "existing" ? "already_connected" : "unavailable";
}
