import { v } from "convex/values";
import { internalMutation } from "../_generated/server";
import { replaceItems } from "./mealItemsStore";

/** То же, что replaceMealItems, для серверных действий (анализ ИИ). */
export const replaceMealItemsInternal = internalMutation({
  args: {
    mealId: v.id("meals"),
    userId: v.id("users"),
    foods: v.array(v.object({ foodId: v.id("foods"), grams: v.number() })),
  },
  handler: async (ctx, { mealId, userId, foods }) => {
    const meal = await ctx.db.get(mealId);
    if (!meal) throw new Error("Meal not found");
    if (meal.userId !== userId) throw new Error("Forbidden");

    await replaceItems(ctx, meal, foods);
    return null;
  },
});

export default replaceMealItemsInternal;
