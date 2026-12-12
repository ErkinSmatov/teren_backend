import { defineTable } from "convex/server";
import { v } from "convex/values";
import { fdcNutrientsValidator } from "./fdcNutrients";

/** Название на английском (из источника) и на русском (перевод ИИ). */
const localized = v.object({ en: v.string(), ru: v.optional(v.string()) });

/** Откуда продукт: база USDA FDC или Open Food Facts (по штрихкоду). */
const foodSource = v.union(
  v.object({
    source: v.literal("fdc"),
    id: v.number(),
    dataType: v.union(
      v.literal("Foundation"),
      v.literal("Legacy"),
      v.literal("Survey"),
    ),
  }),
  v.object({ source: v.literal("off"), id: v.string() }),
);

/** Продукт из справочника. Все количества — на 100 г. */
export const foodsFields = {
  identity: foodSource,
  name: localized,
  category: v.optional(localized),
  /** Белки, жиры, углеводы в граммах; калории считаются из них. */
  macroNutrients: v.object({
    protein: v.number(),
    fat: v.number(),
    carbs: v.number(),
  }),
  /** Полное разложение по нутриентам FDC, в граммах. */
  nutrients: fdcNutrientsValidator,
  /** Оценка полезности 1–100, ставит ИИ при первом использовании. */
  healthScore: v.optional(v.number()),
  /** Вектор названия для поиска похожих продуктов (Gemini, 768). */
  embedding: v.optional(v.array(v.float64())),
  hasEmbedding: v.boolean(),
};

export const foods = defineTable(foodsFields)
  .index("byIdentitySourceId", ["identity.source", "identity.id"])
  .index("byHasEmbedding", ["hasEmbedding"])
  .vectorIndex("byEmbedding", {
    vectorField: "embedding",
    dimensions: 768,
    filterFields: ["identity.source"],
  });
