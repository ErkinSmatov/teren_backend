import { defineTable } from "convex/server";
import { v } from "convex/values";

// Разделы данных пациента, доступ к которым журналируется.
// Синхронно с ACCESS_SECTIONS в lib/observers/accessLog.ts.
export const accessSectionValidator = v.union(
  v.literal("meals"),
  v.literal("glucose"),
  v.literal("bloodPressure"),
  v.literal("steps"),
  v.literal("weight"),
  v.literal("history"),
  v.literal("notes")
);

// Фаза 79, D-06/D-07: журнал доступа врача к данным пациента.
// В записи только id, раздел и время — без значений данных пациента (ASVS V7).
// Хранение бессрочно, удаление вместе с аккаунтом (D-09).
export const accessLogsFields = {
  observerId: v.id("users"),
  patientId: v.id("users"),
  section: accessSectionValidator,
  accessedAt: v.number(),
  // Фаза 80, D-17: канал и исход доступа. Optional: старые записи валидны.
  channel: v.optional(v.union(v.literal("app"), v.literal("web"))),
  outcome: v.optional(v.union(v.literal("granted"), v.literal("denied"))),
};

export const accessLogs = defineTable(accessLogsFields)
  .index("byObserverIdAndPatientIdAndSectionAndAccessedAt", [
    "observerId",
    "patientId",
    "section",
    "accessedAt",
  ])
  .index("byPatientIdAndAccessedAt", ["patientId", "accessedAt"])
  .index("byObserverId", ["observerId"]);
