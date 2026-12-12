import { defineTable } from "convex/server";
import { v } from "convex/values";

export const glucoseAggregateValidator = v.object({
  unit: v.union(v.literal("mmol/L"), v.literal("mg/dL")),
  average: v.number(),
  min: v.number(),
  max: v.number(),
  count: v.number(),
});

export const bloodPressureAggregateValidator = v.object({
  count: v.number(),
  avgSystolic: v.number(),
  avgDiastolic: v.number(),
  avgPulse: v.optional(v.number()),
  lastSystolic: v.number(),
  lastDiastolic: v.number(),
  lastPulse: v.optional(v.number()),
  lastRecordedAt: v.number(),
});

// Фаза 79, D-10: дневные агрегаты пациента. Строка пишется только internal
// recalcDay, пересчёт всегда из исходных данных. Поля совпадают с контрактом
// DayAggregateValues (lib/aggregates/computeDayAggregate.ts).
export const dailyAggregatesFields = {
  userId: v.id("users"),
  // YYYY-MM-DD в поясе пациента
  date: v.string(),
  // Пояс, по которому посчитан день (смысл как у Date.getTimezoneOffset())
  timezoneOffsetMinutes: v.number(),
  mealsCount: v.number(),
  calories: v.number(),
  protein: v.number(),
  carbs: v.number(),
  fat: v.number(),
  glucose: v.optional(glucoseAggregateValidator),
  bloodPressure: v.optional(bloodPressureAggregateValidator),
  steps: v.optional(v.number()),
  activeEnergyKcal: v.optional(v.number()),
  distanceMeters: v.optional(v.number()),
  weight: v.optional(v.number()),
  updatedAt: v.number(),
};

export const dailyAggregates = defineTable(dailyAggregatesFields).index(
  "byUserIdAndDate",
  ["userId", "date"]
);
