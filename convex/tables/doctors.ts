import { defineTable } from "convex/server";
import { v } from "convex/values";
import { clinicRoleValidator } from "./clinics";

// Фазы 78–80. Строки Фаз 78–79 пишутся internal-мутацией на пациентских
// аккаунтах; строки веба TerenDesk (Фаза 80) помечены origin "web".
// Все добавленные в Фазе 80 поля optional: мобильное приложение не ломается.
// Документы врача не хранятся (D-10): полей файлов и storage id нет.
export const doctorsFields = {
  userId: v.id("users"),
  fullName: v.string(),
  // LINK-05 читает clinic: поле остаётся обязательной строкой.
  clinic: v.string(),
  status: v.union(
    v.literal("pending"),
    v.literal("verified"),
    v.literal("rejected")
  ),
  origin: v.optional(v.literal("web")),
  // D-04: поля регистрации. requestedClinic — свободный текст (D-11).
  email: v.optional(v.string()),
  phone: v.optional(v.string()),
  specialty: v.optional(v.string()),
  requestedClinic: v.optional(v.string()),
  // D-12, D-13: ровно одна клиника и роль в ней.
  clinicId: v.optional(v.id("clinics")),
  clinicRole: v.optional(clinicRoleValidator),
  createdAt: v.optional(v.number()),
  verifiedAt: v.optional(v.number()),
  rejectedAt: v.optional(v.number()),
  verifiedBy: v.optional(v.id("users")),
};

export const doctors = defineTable(doctorsFields)
  .index("byUserId", ["userId"])
  .index("byOriginAndStatus", ["origin", "status"])
  .index("byClinicId", ["clinicId"]);
