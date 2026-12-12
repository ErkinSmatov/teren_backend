import type { Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { isActiveLink, pickEffectiveLink } from "@/lib/observers/linkStatus";

// Потолок связей одного врача: защита от неограниченной выборки.
const DOCTOR_LINKS_CEILING = 5000;

export type DoctorPatient = {
  patientId: Id<"users">;
  ordinal: number;
  linkedAt: number | null;
};

/**
 * Активные пациенты врача с порядковым номером для «Пациент №N».
 * Номер стабилен: позиция пациента среди уникальных patientId всех связей
 * врача (любой статус), упорядоченных по _creationTime первой связи, с 1.
 * Вызывается только после проверки врача шлюзом (doctorUserId из ctx.gate).
 */
export async function loadDoctorPatients(
  ctx: QueryCtx | MutationCtx,
  doctorUserId: Id<"users">
): Promise<DoctorPatient[]> {
  // Индекс byObserverId отдаёт строки в порядке _creationTime.
  const links = await ctx.db
    .query("observerLinks")
    .withIndex("byObserverId", (q) => q.eq("observerId", doctorUserId))
    .take(DOCTOR_LINKS_CEILING);

  const groups = new Map<string, typeof links>();
  for (const link of links) {
    const key = String(link.patientId);
    const group = groups.get(key);
    if (group) group.push(link);
    else groups.set(key, [link]);
  }

  const result: DoctorPatient[] = [];
  let ordinal = 0;
  for (const group of groups.values()) {
    ordinal += 1; // Map сохраняет порядок первой вставки = первой связи
    const effective = pickEffectiveLink(group);
    if (!effective || !isActiveLink(effective)) continue;
    result.push({
      patientId: effective.patientId,
      ordinal,
      linkedAt: effective.confirmedAt ?? null,
    });
  }
  return result;
}
