import type { Doc } from "@/convex/_generated/dataModel";

/**
 * Open Food Facts отдаёт нутриенты плоско: "<имя>_100g" в граммах на 100 г
 * (энергия в ккал). Здесь — соответствие их имён полям foods.nutrients.
 */
const OFF_TO_FOOD_FIELD = {
  proteins: "protein",
  fat: "totalLipidFat",
  "saturated-fat": "fattyAcidsTotalSaturated",
  "monounsaturated-fat": "fattyAcidsTotalMonounsaturated",
  "polyunsaturated-fat": "fattyAcidsTotalPolyunsaturated",
  "trans-fat": "fattyAcidsTotalTrans",
  cholesterol: "cholesterol",
  carbohydrates: "carbohydrateByDifference",
  sugars: "sugarsTotal",
  fiber: "fiberTotalDietary",
  "energy-kcal": "energy",
  sodium: "sodiumNa",
  potassium: "potassiumK",
  calcium: "calciumCa",
  magnesium: "magnesiumMg",
  iron: "ironFe",
  zinc: "zincZn",
  "vitamin-a": "vitaminAIu",
  "vitamin-b1": "thiamin",
  "vitamin-b2": "riboflavin",
  "vitamin-pp": "niacin",
  "vitamin-b6": "vitaminB6",
  "vitamin-b9": "folateTotal",
  "vitamin-b12": "vitaminB12",
  "vitamin-c": "vitaminCTotalAscorbicAcid",
  "vitamin-d": "vitaminDD2D3",
  "vitamin-e": "vitaminEAlphaTocopherol",
  "vitamin-k": "vitaminKPhylloquinone",
  alcohol: "alcoholEthyl",
  caffeine: "caffeine",
} as const satisfies Record<string, keyof Doc<"foods">["nutrients"]>;

type Nutriments = Record<string, unknown>;

/** Число на 100 г или undefined, если OFF не знает значения. */
function per100g(nutriments: Nutriments, name: string): number | undefined {
  const value = nutriments[`${name}_100g`];
  return typeof value === "number" ? value : undefined;
}

/** БЖУ продукта на 100 г; неизвестное считаем нулём. */
export function offMacros(nutriments: Nutriments) {
  return {
    protein: per100g(nutriments, "proteins") ?? 0,
    fat: per100g(nutriments, "fat") ?? 0,
    carbs: per100g(nutriments, "carbohydrates") ?? 0,
  };
}

/** Все известные нам нутриенты продукта OFF. */
export function offNutrients(
  nutriments: Nutriments,
): Doc<"foods">["nutrients"] {
  const result: Doc<"foods">["nutrients"] = {};
  for (const [offName, field] of Object.entries(OFF_TO_FOOD_FIELD)) {
    const value = per100g(nutriments, offName);
    if (value !== undefined) result[field] = value;
  }
  return result;
}
