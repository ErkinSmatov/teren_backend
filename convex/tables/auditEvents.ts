import { defineTable } from "convex/server";
import { v } from "convex/values";
import { clinicRoleValidator } from "./clinics";

// Фаза 80, D-16/D-17: журнал событий безопасности TerenDesk.
// Только id, тип события, время и коды: без медданных, паролей, кодов и
// TOTP-URI (ASVS V7). Не удаляется вместе с аккаунтом.
export const auditEventValidator = v.union(
  v.literal("password_sign_in"),
  v.literal("sign_out"),
  v.literal("registration_completed"),
  v.literal("totp_enrolled"),
  v.literal("totp_verified"),
  v.literal("totp_failed"),
  v.literal("totp_locked"),
  v.literal("totp_reset"),
  v.literal("access_denied"),
  v.literal("doctor_verified"),
  v.literal("doctor_rejected"),
  v.literal("clinic_created"),
  v.literal("clinic_linked"),
  v.literal("role_changed"),
  v.literal("platform_admin_created"),
  // Фаза 81, D-12: подключение пациента по номеру. Номер и код не пишутся.
  v.literal("connect_code_requested"),
  v.literal("connect_phone_confirmed"),
  v.literal("connect_link_created"),
  v.literal("connect_cancelled"),
  v.literal("connect_matched"),
  // Фаза 82: открытие списка пациентов (D-03) и операции с заметками (D-10).
  // Текст заметок и значения не пишутся.
  v.literal("patient_list_viewed"),
  v.literal("note_created"),
  v.literal("note_updated"),
  v.literal("note_deleted")
);

// Строго заданный объект: свободных полей для данных нет.
export const auditMetaValidator = v.object({
  code: v.optional(v.string()),
  fn: v.optional(v.string()),
  clinicId: v.optional(v.id("clinics")),
  fromRole: v.optional(clinicRoleValidator),
  toRole: v.optional(clinicRoleValidator),
  fromStatus: v.optional(v.string()),
  toStatus: v.optional(v.string()),
  // Число видимых строк списка, D-03; не медданные
  rows: v.optional(v.number()),
});

export const auditEventsFields = {
  actorUserId: v.optional(v.id("users")),
  targetUserId: v.optional(v.id("users")),
  event: auditEventValidator,
  at: v.number(),
  meta: v.optional(auditMetaValidator),
};

export const auditEvents = defineTable(auditEventsFields)
  .index("byActorUserIdAndAt", ["actorUserId", "at"])
  .index("byTargetUserIdAndAt", ["targetUserId", "at"])
  .index("byEventAndAt", ["event", "at"])
  // Фаза 82: дедуп события списка (D-03)
  .index("byActorUserIdAndEventAndAt", ["actorUserId", "event", "at"]);
