import { defineTable } from "convex/server";
import { v } from "convex/values";

export const bloodPressureReadingsFields = {
  userId: v.id("users"),
  systolic: v.number(),
  diastolic: v.number(),
  pulse: v.optional(v.number()),
  // Фаза 79, D-05: время измерения, мс UTC. Обязателен после
  // backfillBloodPressureRecordedAt (Фаза 79, план 08). createReading всегда
  // подставляет значение, поэтому старые клиенты без аргумента не ломаются.
  // На prod деплоить только после миграции prod (prod-deferred, план 08).
  recordedAt: v.number(),
};

export const bloodPressureReadings = defineTable(bloodPressureReadingsFields)
  .index("byUserId", ["userId"])
  .index("byUserIdAndRecordedAt", ["userId", "recordedAt"]);
