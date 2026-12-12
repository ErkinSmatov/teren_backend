import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import type { ActionCtx } from "../../_generated/server";
import { foodMacros, foodNutrients } from "@/lib/food/foodPer100g";
import calculateHealthScore from "./calculateHealthScore";
import searchFdcCandidates from "./searchFdcCandidates";
import selectCandidates from "./selectCandidates";
import translateFood from "./translateFood";

/** Ингредиент, который человек подтвердил на экране проверки. */
export type ConfirmedItem = {
  name: string;
  nameRu?: string;
  grams: number;
};

/**
 * Дозаполняет продукт FDC тем, чего у него ещё нет: русским названием
 * и оценкой полезности. Делается один раз и сохраняется в базе.
 */
async function completeFood(ctx: ActionCtx, food: Doc<"foods">) {
  const tasks: Promise<unknown>[] = [];
  if (!food.name.ru) {
    tasks.push(
      translateFood({
        nameEn: food.name.en,
        categoryEn: food.category?.en,
      }).then(({ nameRu, categoryRu }) =>
        ctx.runMutation(internal.foods.updateFoodTranslation.default, {
          id: food._id,
          nameRu,
          categoryRu,
        }),
      ),
    );
  }
  if (food.healthScore === undefined) {
    tasks.push(
      calculateHealthScore({
        name: food.name.en,
        macros: foodMacros(food),
        nutrients: foodNutrients(food),
      }).then((healthScore) =>
        ctx.runMutation(internal.foods.updateFoodHealthScore.default, {
          id: food._id,
          healthScore,
        }),
      ),
    );
  }
  await Promise.all(tasks);
}

/**
 * Шаги 2–4 анализа: поиск в базе, выбор продуктов моделью, запись
 * ингредиентов в блюдо. В конце блюдо помечается готовым и
 * проверяются награды.
 */
export async function processDetectedItems({
  ctx,
  mealId,
  userId,
  mealName,
  detectedItems,
  imageUrl,
  description,
}: {
  ctx: ActionCtx;
  mealId: Id<"meals">;
  userId: Id<"users">;
  mealName: string;
  detectedItems: ConfirmedItem[];
  imageUrl?: string;
  description?: string;
}) {
  const items = detectedItems.map((item) => ({
    ...item,
    nameRu: item.nameRu ?? item.name,
  }));

  const candidatesByItem = await searchFdcCandidates({
    ctx,
    detectedItems: items,
  });
  const selected = await selectCandidates({
    detectedItems: items,
    candidatesByItem,
    imageUrl,
    description,
  });

  const foods = await Promise.all(
    selected.map(async ({ fdcId, grams }) => {
      const food = await ctx.runQuery(
        internal.foods.getFoodByIdentityInternal.default,
        { identity: { source: "fdc", id: fdcId } },
      );
      if (food === null) return null;
      await completeFood(ctx, food);
      return { foodId: food._id, grams };
    }),
  );

  await ctx.runMutation(internal.meals.replaceMealItemsInternal.default, {
    mealId,
    userId,
    foods: foods.filter((food) => food !== null),
  });
  await ctx.runMutation(internal.meals.updateMealInternal.default, {
    id: mealId,
    userId,
    meal: { status: "done", name: mealName },
  });
  await ctx.runMutation(internal.badges.checkAndAwardBadges.default, {
    userId,
  });
}
