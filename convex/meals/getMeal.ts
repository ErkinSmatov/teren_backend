import { v } from "convex/values";
import { query } from "../_generated/server";
import { findOwnMeal, itemsWithFood, requireUserId } from "./ownMeal";

/** Блюдо с ингредиентами для экрана блюда. Удалённое не отдаём. */
const getMeal = query({
  args: { mealId: v.id("meals") },
  handler: async (ctx, { mealId }) => {
    const userId = await requireUserId(ctx);
    const meal = await findOwnMeal(ctx, userId, mealId);
    if (meal === null || meal.status === "deleted") return null;
    return { meal, mealItems: await itemsWithFood(ctx, mealId) };
  },
});

export default getMeal;
