import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { scheduleRecalcForTimes } from "../aggregates/scheduleDayRecalc";
import { foodMacros, foodMicros, foodNutrients } from "@/lib/food/foodPer100g";
import { getMealTime } from "@/lib/meals/getMealTime";
import { type PortionPer100g, sumPortions } from "@/lib/nutrition/nutrientMath";

export type FoodPortion = { foodId: Id<"foods">; grams: number };

/** Сохраняет итоги блюда и ставит пересчёт дневной сводки. */
async function saveTotals(
  ctx: MutationCtx,
  meal: Doc<"meals">,
  portions: PortionPer100g[],
) {
  await ctx.db.patch(meal._id, sumPortions(portions));
  await scheduleRecalcForTimes(ctx, meal.userId, [getMealTime(meal)]);
}

const itemsOf = (ctx: MutationCtx, mealId: Id<"meals">) =>
  ctx.db
    .query("mealItems")
    .withIndex("byMealId", (q) => q.eq("mealId", mealId))
    .collect();

/**
 * Заменяет все ингредиенты блюда новыми и пересчитывает итоги.
 * У каждого ингредиента сохраняется снимок нутриентов продукта на 100 г,
 * чтобы будущие правки справочника не меняли уже записанные блюда.
 * Проверку владельца делает вызывающий код.
 */
export async function replaceItems(
  ctx: MutationCtx,
  meal: Doc<"meals">,
  foods: FoodPortion[],
) {
  const ids = [...new Set(foods.map((f) => f.foodId))];
  const docs = await Promise.all(ids.map((id) => ctx.db.get(id)));
  const foodById = new Map(ids.map((id, i) => [id, docs[i]]));

  const items = foods.map(({ foodId, grams }) => {
    const food = foodById.get(foodId);
    if (!food) throw new Error(`Food not found: ${foodId}`);
    return {
      mealId: meal._id,
      foodId,
      grams,
      macrosPer100g: foodMacros(food),
      microsPer100g: foodMicros(food),
      nutrientsPer100g: foodNutrients(food),
    };
  });

  const old = await itemsOf(ctx, meal._id);
  await Promise.all(old.map((item) => ctx.db.delete(item._id)));
  await Promise.all(items.map((item) => ctx.db.insert("mealItems", item)));
  await saveTotals(ctx, meal, items);
}

/** Пересчитывает итоги блюда по уже записанным ингредиентам. */
export async function updateMealTotals(ctx: MutationCtx, mealId: Id<"meals">) {
  const meal = await ctx.db.get(mealId);
  if (!meal) return;
  await saveTotals(ctx, meal, await itemsOf(ctx, mealId));
}
