import { describe, expect, it } from "vitest";
import { foodMacros, foodMicros, foodNutrients } from "@/lib/food/foodPer100g";
import {
  scaleNutrients,
  sumNutrients,
  sumPortions,
  zeroNutrients,
} from "./nutrientMath";

const oil = {
  macroNutrients: { protein: 0, fat: 100, carbs: 0 },
  nutrients: { fattyAcidsTotalSaturated: 14 },
  healthScore: 40,
};
const cucumber = {
  macroNutrients: { protein: 1, fat: 0, carbs: 3 },
  nutrients: { fiberTotalDietary: 0.5, totalSugars: 1.7, sodiumNa: 0.002 },
  healthScore: 90,
};

const portion = (food: typeof oil | typeof cucumber, grams: number) => ({
  grams,
  macrosPer100g: foodMacros(food),
  microsPer100g: foodMicros(food),
  nutrientsPer100g: foodNutrients(food),
});

describe("foodPer100g", () => {
  it("считает калории из БЖУ и берёт запасные поля FDC", () => {
    expect(foodMacros(cucumber).calories).toBe(16);
    expect(foodMicros(cucumber)).toEqual({
      score: 90,
      fiber: 0.5,
      sugar: 1.7,
      sodium: 0.002,
    });
    expect(foodNutrients(cucumber).carbs.net).toBe(2.5);
  });

  it("ставит нейтральную оценку, если ИИ её ещё не дал", () => {
    expect(foodMicros({ ...oil, healthScore: undefined }).score).toBe(50);
  });
});

describe("nutrientMath", () => {
  it("масштабирует и складывает все показатели", () => {
    const n = foodNutrients(oil);
    const doubled = sumNutrients(n, n);
    expect(doubled).toEqual(scaleNutrients(n, 2));
    expect(doubled.fats.saturated).toBe(28);
    expect(sumNutrients(zeroNutrients(), n)).toEqual(n);
  });

  it("итог блюда: граммы учтены, оценка взвешена по калориям", () => {
    const totals = sumPortions([portion(oil, 10), portion(cucumber, 200)]);
    expect(totals.totalMacros).toEqual({
      calories: 90 + 32,
      protein: 2,
      fat: 10,
      carbs: 6,
    });
    expect(totals.totalMicros.score).toBeCloseTo((40 * 90 + 90 * 32) / 122);
    expect(totals.totalMicros.fiber).toBe(1);
    expect(totals.totalNutrients.fats.saturated).toBeCloseTo(1.4);
  });

  it("пустое блюдо даёт нули и оценку 0", () => {
    const totals = sumPortions([]);
    expect(totals.totalMacros.calories).toBe(0);
    expect(totals.totalMicros.score).toBe(0);
    expect(totals.totalNutrients).toEqual(zeroNutrients());
  });
});
