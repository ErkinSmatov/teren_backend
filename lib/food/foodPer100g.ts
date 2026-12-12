import type { Doc } from "@/convex/_generated/dataModel";
import type {
  MacrosType,
  MicrosType,
  NutrientsType,
} from "@/convex/tables/mealItems";
import macrosToKcal from "@/lib/utils/macrosToKcal";

type Food = Pick<Doc<"foods">, "macroNutrients" | "nutrients" | "healthScore">;

/** Оценка, пока ИИ её не поставил: «ни хорошо, ни плохо». */
const NEUTRAL_HEALTH_SCORE = 50;

/** Первое известное значение; в FDC одно и то же бывает под разными номерами. */
const pick = (...values: (number | undefined)[]) =>
  values.find((value) => value !== undefined) ?? 0;

const sugars = (n: Food["nutrients"]) => pick(n.sugarsTotal, n.totalSugars);

/** БЖУ продукта на 100 г, калории считаем сами из БЖУ. */
export function foodMacros({ macroNutrients: m }: Food): MacrosType {
  return {
    calories: macrosToKcal(m),
    protein: m.protein,
    fat: m.fat,
    carbs: m.carbs,
  };
}

/** Короткая сводка для карточки ингредиента. */
export function foodMicros({ nutrients: n, healthScore }: Food): MicrosType {
  return {
    score: healthScore ?? NEUTRAL_HEALTH_SCORE,
    fiber: pick(n.fiberTotalDietary),
    sugar: sugars(n),
    sodium: pick(n.sodiumNa),
  };
}

/** Разложение по нутриентам на 100 г в формате экрана «Нутриенты». */
export function foodNutrients({
  macroNutrients: m,
  nutrients: n,
}: Food): NutrientsType {
  const fiber = pick(n.fiberTotalDietary);
  return {
    carbs: {
      total: m.carbs,
      net: m.carbs - fiber,
      fiber,
      sugar: sugars(n),
    },
    fats: {
      total: m.fat,
      saturated: pick(n.fattyAcidsTotalSaturated),
      monounsaturated: pick(n.fattyAcidsTotalMonounsaturated),
      polyunsaturated: pick(n.fattyAcidsTotalPolyunsaturated),
      trans: pick(n.fattyAcidsTotalTrans),
      cholesterol: pick(n.cholesterol),
    },
    protein: {
      total: m.protein,
      leucine: pick(n.leucine),
      isoleucine: pick(n.isoleucine),
      valine: pick(n.valine),
      tryptophan: pick(n.tryptophan),
    },
    vitamins: {
      // Для A и фолата берём эквиваленты активности (RAE, DFE), если есть.
      a: pick(n.vitaminARae, n.vitaminAIu),
      b12: pick(n.vitaminB12),
      b9: pick(n.folateDfe, n.folateTotal),
      c: pick(n.vitaminCTotalAscorbicAcid),
      d: pick(n.vitaminDD2D3InternationalUnits),
      e: pick(n.vitaminEAlphaTocopherol),
      k: pick(n.vitaminKPhylloquinone),
    },
    minerals: {
      sodium: pick(n.sodiumNa),
      potassium: pick(n.potassiumK),
      magnesium: pick(n.magnesiumMg),
      calcium: pick(n.calciumCa),
      iron: pick(n.ironFe),
      zinc: pick(n.zincZn),
    },
    other: {
      water: pick(n.water),
      caffeine: pick(n.caffeine),
      alcohol: pick(n.alcoholEthyl),
    },
  };
}
