import { v } from "convex/values";
import { query } from "../_generated/server";
import { findOwnMeal, requireUserId } from "../meals/ownMeal";

/** Один ингредиент с продуктом для экрана ингредиента. */
const getMealItem = query({
  args: { mealItemId: v.id("mealItems") },
  handler: async (ctx, { mealItemId }) => {
    const userId = await requireUserId(ctx);
    const item = await ctx.db.get(mealItemId);
    if (item === null) return null;
    if ((await findOwnMeal(ctx, userId, item.mealId)) === null) {
      throw new Error("Meal not found");
    }
    return { ...item, food: await ctx.db.get(item.foodId) };
  },
});

export default getMealItem;
