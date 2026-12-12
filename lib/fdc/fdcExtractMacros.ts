import type { FoodItem } from "./fdcFood";

type FdcNutrients = FoodItem["foodNutrients"];

/** Номера нутриентов FDC; первый найденный в списке побеждает. */
const PROTEIN = [1003];
const FAT = [1004, 1085];
const CARBS = [1005, 1050];
const SUGARS = 1063;
const STARCH = 1009;
const FIBER = 1079;

/** Первое неотрицательное значение среди нужных номеров. */
function firstAmount(
  nutrients: FdcNutrients,
  ids: number[],
): number | undefined {
  const found = nutrients.find(
    ({ nutrient, amount }) =>
      ids.includes(nutrient.id) && amount != null && amount >= 0,
  );
  return found?.amount ?? undefined;
}

/**
 * БЖУ продукта FDC на 100 г. Если углеводов нет в данных,
 * складываем сахара, крахмал и клетчатку.
 */
export default function fdcExtractMacros(item: FoodItem) {
  const list = item.foodNutrients;
  const amount = (ids: number[]) => firstAmount(list, ids) ?? 0;
  const carbs =
    firstAmount(list, CARBS) ??
    amount([SUGARS]) + amount([STARCH]) + amount([FIBER]);
  return { protein: amount(PROTEIN), fat: amount(FAT), carbs };
}
