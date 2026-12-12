import type {
  MacrosType,
  MicrosType,
  NutrientsType,
} from "@/convex/tables/mealItems";

/**
 * Арифметика над разложением по нутриентам (группа → показатель → граммы).
 * Набор групп и показателей берётся из ZERO_NUTRIENTS, поэтому новое поле
 * в mealItems достаточно добавить туда.
 */
export const ZERO_NUTRIENTS: NutrientsType = {
  carbs: { total: 0, net: 0, fiber: 0, sugar: 0 },
  fats: {
    total: 0,
    saturated: 0,
    monounsaturated: 0,
    polyunsaturated: 0,
    trans: 0,
    cholesterol: 0,
  },
  protein: { total: 0, leucine: 0, isoleucine: 0, valine: 0, tryptophan: 0 },
  vitamins: { a: 0, b12: 0, b9: 0, c: 0, d: 0, e: 0, k: 0 },
  minerals: {
    sodium: 0,
    potassium: 0,
    magnesium: 0,
    calcium: 0,
    iron: 0,
    zinc: 0,
  },
  other: { water: 0, caffeine: 0, alcohol: 0 },
};

type Table = Record<string, Record<string, number>>;

/** Строит новое разложение, вычисляя каждый показатель через `value`. */
function mapNutrients(
  value: (group: string, metric: string) => number,
): NutrientsType {
  const result: Table = {};
  for (const [group, metrics] of Object.entries(ZERO_NUTRIENTS)) {
    result[group] = {};
    for (const metric of Object.keys(metrics)) {
      result[group][metric] = value(group, metric);
    }
  }
  return result as NutrientsType;
}

const read = (n: NutrientsType, group: string, metric: string) =>
  (n as unknown as Partial<Table>)[group]?.[metric] ?? 0;

/** Пустое разложение: все показатели 0. Каждый раз новый объект. */
export function zeroNutrients(): NutrientsType {
  return mapNutrients(() => 0);
}

export function sumNutrients(
  a: NutrientsType,
  b: NutrientsType,
): NutrientsType {
  return mapNutrients((g, m) => read(a, g, m) + read(b, g, m));
}

export function scaleNutrients(
  n: NutrientsType,
  factor: number,
): NutrientsType {
  return mapNutrients((g, m) => read(n, g, m) * factor);
}

export function scaleMacros(m: MacrosType, factor: number): MacrosType {
  return {
    calories: m.calories * factor,
    protein: m.protein * factor,
    fat: m.fat * factor,
    carbs: m.carbs * factor,
  };
}

/** Оценка полезности не зависит от веса, масштабируются только количества. */
export function scaleMicros(m: MicrosType, factor: number): MicrosType {
  return {
    score: m.score,
    fiber: m.fiber * factor,
    sugar: m.sugar * factor,
    sodium: m.sodium * factor,
  };
}

/** Данные ингредиента, из которых считается итог блюда. */
export type PortionPer100g = {
  grams: number;
  macrosPer100g: MacrosType;
  microsPer100g: MicrosType;
  nutrientsPer100g: NutrientsType;
};

export type MealTotals = {
  totalMacros: MacrosType;
  totalMicros: MicrosType;
  totalNutrients: NutrientsType;
};

/**
 * Итог блюда по его ингредиентам. Количества складываются с учётом граммов.
 * Оценка полезности — среднее оценок, взвешенное по калориям
 * (масло в салате влияет сильнее, чем лист салата).
 */
export function sumPortions(portions: PortionPer100g[]): MealTotals {
  let macros: MacrosType = { calories: 0, protein: 0, fat: 0, carbs: 0 };
  let micros: MicrosType = { score: 0, fiber: 0, sugar: 0, sodium: 0 };
  let nutrients = zeroNutrients();
  let scoreByCalories = 0;

  for (const p of portions) {
    const factor = p.grams / 100;
    const m = scaleMacros(p.macrosPer100g, factor);
    const mi = scaleMicros(p.microsPer100g, factor);
    macros = {
      calories: macros.calories + m.calories,
      protein: macros.protein + m.protein,
      fat: macros.fat + m.fat,
      carbs: macros.carbs + m.carbs,
    };
    micros = {
      score: 0,
      fiber: micros.fiber + mi.fiber,
      sugar: micros.sugar + mi.sugar,
      sodium: micros.sodium + mi.sodium,
    };
    nutrients = sumNutrients(
      nutrients,
      scaleNutrients(p.nutrientsPer100g, factor),
    );
    scoreByCalories += mi.score * m.calories;
  }

  micros.score = macros.calories > 0 ? scoreByCalories / macros.calories : 0;
  return {
    totalMacros: macros,
    totalMicros: micros,
    totalNutrients: nutrients,
  };
}
