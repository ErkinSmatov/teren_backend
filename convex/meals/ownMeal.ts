import { getAuthUserId } from "@convex-dev/auth/server";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

/** id вошедшего пользователя или ошибка Unauthorized. */
export async function requireUserId(ctx: QueryCtx): Promise<Id<"users">> {
  const userId = await getAuthUserId(ctx);
  if (userId === null) throw new Error("Unauthorized");
  return userId;
}

/**
 * Блюдо, которое принадлежит пользователю. Нет блюда: null.
 * Чужое блюдо: ошибка Forbidden, чтобы не выдать чужие данные.
 */
export async function findOwnMeal(
  ctx: QueryCtx,
  userId: Id<"users">,
  mealId: Id<"meals">,
): Promise<Doc<"meals"> | null> {
  const meal = await ctx.db.get(mealId);
  if (meal === null) return null;
  if (meal.userId !== userId) throw new Error("Forbidden");
  return meal;
}

/** Ингредиенты блюда вместе с продуктами справочника. */
export async function itemsWithFood(ctx: QueryCtx, mealId: Id<"meals">) {
  const items = await ctx.db
    .query("mealItems")
    .withIndex("byMealId", (q) => q.eq("mealId", mealId))
    .collect();
  return Promise.all(
    items.map(async (item) => ({
      ...item,
      food: await ctx.db.get(item.foodId),
    })),
  );
}
