import { defineTable } from "convex/server";
import { v } from "convex/values";

// Фаза 82, D-09/D-10: заметки врача к пациенту. Видны врачам клиники автора
// с активной связью; правит только автор; удаляются с аккаунтом пациента.
// Текст не пишется в аудит и логи (ASVS V7).
export const doctorNotesFields = {
  patientId: v.id("users"),
  authorUserId: v.id("users"),
  // Клиника автора на момент создания
  clinicId: v.id("clinics"),
  text: v.string(),
  createdAt: v.number(),
  updatedAt: v.optional(v.number()),
};

export const doctorNotes = defineTable(doctorNotesFields)
  .index("byPatientIdAndCreatedAt", ["patientId", "createdAt"])
  .index("byAuthorUserId", ["authorUserId"]);
