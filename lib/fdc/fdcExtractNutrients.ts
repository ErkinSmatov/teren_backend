import type { Doc } from "@/convex/_generated/dataModel";
import { FDC_NUTRIENT_KEY_BY_ID } from "@/convex/tables/fdcNutrients";
import type { FoodItem } from "./fdcFood";

/** Во сколько раз единица меньше грамма. Остальные единицы (г, ккал, МЕ) как есть. */
const unitsPerGram: Partial<Record<string, number>> = {
  mg: 1_000,
  µg: 1_000_000,
};

/** Все известные нутриенты продукта FDC, приведённые к граммам. */
export default function fdcExtractNutrients(
  item: FoodItem,
): Doc<"foods">["nutrients"] {
  const nutrients: Partial<Record<string, number>> = {};
  for (const { nutrient, amount } of item.foodNutrients) {
    if (amount === undefined || amount === null) continue;
    const key = FDC_NUTRIENT_KEY_BY_ID.get(nutrient.id);
    if (key === undefined) continue;
    nutrients[key] = amount / (unitsPerGram[nutrient.unitName] ?? 1);
  }
  return nutrients;
}
