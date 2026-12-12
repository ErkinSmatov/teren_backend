import { describe, expect, it } from "vitest";
import { offMacros, offNutrients } from "./offNutriments";

describe("offNutriments", () => {
  const nutriments = {
    proteins_100g: 3.2,
    fat_100g: 2.5,
    carbohydrates: 4.7,
    sugars_100g: 4.7,
    "energy-kcal_100g": 52,
    sodium_100g: 0.04,
    "vitamin-b12_100g": 0.0000004,
    salt_100g: 0.1,
    fiber_100g: "n/a",
  };

  it("берёт БЖУ на 100 г, неизвестное — 0", () => {
    expect(offMacros(nutriments)).toEqual({ protein: 3.2, fat: 2.5, carbs: 0 });
  });

  it("переносит только известные числовые поля", () => {
    expect(offNutrients(nutriments)).toEqual({
      protein: 3.2,
      totalLipidFat: 2.5,
      sugarsTotal: 4.7,
      energy: 52,
      sodiumNa: 0.04,
      vitaminB12: 0.0000004,
    });
  });
});
