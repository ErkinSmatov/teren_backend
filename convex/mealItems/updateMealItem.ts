import { v } from "convex/values";
import { mutation } from "../_generated/server";
import { updateMealTotals } from "../meals/mealItemsStore";
import { findOwnMeal, requireUserId } from "../meals/ownMeal";

/** Самая большая порция ингредиента, которую можно ввести вручную. */
const MAX_GRAMS = 5000;

/**
 * Человек меняет граммы ингредиента. Остальные поля (продукт, нутриенты,
 * блюдо) клиент менять не может: раньше мутация принимала их все.
 */
export default mutation({
  args: {
    mealItemId: v.id("mealItems"),
    mealItem: v.object({ grams: v.number() }),
  },
  handler: async (ctx, { mealItemId, mealItem: { grams } }) => {
    if (!Number.isFinite(grams) || grams <= 0 || grams > MAX_GRAMS) {
      throw new Error("Invalid grams");
    }
    const userId = await requireUserId(ctx);
    const item = await ctx.db.get(mealItemId);
    if (item === null) throw new Error("Meal item not found");
    if ((await findOwnMeal(ctx, userId, item.mealId)) === null) {
      throw new Error("Meal not found");
    }

    await ctx.db.patch(mealItemId, { grams });
    await updateMealTotals(ctx, item.mealId);
  },
});
