import { defineTable } from "convex/server";
import { v } from "convex/values";
import { nutritionValidators } from "./mealItems";

/**
 * Жизнь блюда: pending (создано) → processing (считает ИИ) → done или
 * error. deleted — мягкое удаление, блюдо скрыто, но не стёрто.
 */
const mealStatus = v.union(
  v.literal("pending"),
  v.literal("processing"),
  v.literal("done"),
  v.literal("error"),
  v.literal("deleted"),
);

/** Ингредиент, который человек подтвердил до подсчёта. */
const confirmedItem = v.object({
  name: v.string(),
  nameRu: v.optional(v.string()),
  grams: v.number(),
});

export const mealsFields = {
  userId: v.id("users"),
  status: mealStatus,
  name: v.optional(v.string()),
  photoStorageId: v.optional(v.id("_storage")),
  /** Текст, если блюдо добавлено описанием. */
  description: v.optional(v.string()),
  confirmedItems: v.optional(v.array(confirmedItem)),
  totalMacros: v.optional(nutritionValidators.macros),
  totalMicros: v.optional(nutritionValidators.micros),
  totalNutrients: v.optional(nutritionValidators.nutrients),
  // Реальное время приёма пищи, мс UTC (фаза 71, D-10). Не заполнено только у
  // строк до бэкфилла — читать через getMealTime().
  eatenAt: v.optional(v.number()),
};

export const meals = defineTable(mealsFields)
  .index("byUserId", ["userId"])
  .index("byUserIdAndEatenAt", ["userId", "eatenAt"]);
