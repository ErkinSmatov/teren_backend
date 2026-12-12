import { getAuthUserId } from "@convex-dev/auth/server";
import { v } from "convex/values";
import { foodMacros, foodNutrients } from "@/lib/food/foodPer100g";
import { offMacros, offNutrients } from "@/lib/off/offNutriments";
import logError from "@/lib/utils/logError";
import { api, internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { action, type ActionCtx } from "../../_generated/server";
import calculateHealthScore from "./calculateHealthScore";

/** Порция по умолчанию для продукта по штрихкоду. */
const DEFAULT_GRAMS = 100;

type OffProduct = { name: string; nutriments: Record<string, unknown> };

const scoreFood = (
  name: string,
  food: Pick<Doc<"foods">, "macroNutrients" | "nutrients">,
) =>
  calculateHealthScore({
    name,
    macros: foodMacros(food),
    nutrients: foodNutrients(food),
  });

/**
 * Находит продукт по штрихкоду в базе или создаёт его из данных
 * Open Food Facts, которые прислал телефон. Без данных вернёт null.
 */
async function findOrCreateFood(
  ctx: ActionCtx,
  barcode: string,
  product: OffProduct | undefined,
): Promise<{ foodId: Id<"foods">; name: string } | null> {
  const known = await ctx.runQuery(api.foods.getFoodByIdentity.default, {
    identity: { source: "off", id: barcode },
  });

  if (known !== null) {
    if (known.healthScore === undefined) {
      await ctx.runMutation(internal.foods.updateFoodHealthScore.default, {
        id: known._id,
        healthScore: await scoreFood(known.name.en, known),
      });
    }
    return { foodId: known._id, name: known.name.ru ?? known.name.en };
  }

  if (product === undefined) return null;
  const macroNutrients = offMacros(product.nutriments);
  const nutrients = offNutrients(product.nutriments);
  const foodId = await ctx.runMutation(internal.foods.createFood.default, {
    food: {
      identity: { source: "off", id: barcode },
      name: { en: product.name, ru: product.name },
      macroNutrients,
      nutrients,
      hasEmbedding: false,
      healthScore: await scoreFood(product.name, { macroNutrients, nutrients }),
    },
  });
  return { foodId, name: product.name };
}

/**
 * Блюдо из продукта по штрихкоду: 100 г продукта.
 * Возвращает id блюда. Если продукт не найден, блюдо остаётся
 * со статусом «error», и телефон показывает «не найдено».
 */
const analyzeMealBarcode = action({
  args: {
    barcode: v.string(),
    eatenAt: v.optional(v.number()),
    product: v.optional(
      v.object({
        name: v.string(),
        nutriments: v.record(v.string(), v.any()),
      }),
    ),
  },
  handler: async (ctx, { barcode, product, eatenAt }): Promise<Id<"meals">> => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) throw new Error("Unauthorized");

    const mealId = await ctx.runMutation(api.meals.createMeal.default, {
      status: "processing",
      eatenAt,
    });
    const finish = (meal: { status: "done" | "error"; name?: string }) =>
      ctx.runMutation(internal.meals.updateMealInternal.default, {
        id: mealId,
        userId,
        meal,
      });

    try {
      const food = await findOrCreateFood(ctx, barcode, product);
      if (food === null) {
        await finish({ status: "error" });
        return mealId;
      }
      await ctx.runMutation(api.meals.replaceMealItems.default, {
        mealId,
        foods: [{ foodId: food.foodId, grams: DEFAULT_GRAMS }],
      });
      await finish({ status: "done", name: food.name });
      await ctx.runMutation(internal.badges.checkAndAwardBadges.default, {
        userId,
      });
      return mealId;
    } catch (error) {
      logError("analyzeMealBarcode", error);
      await finish({ status: "error" }).catch((markError: unknown) => {
        logError("analyzeMealBarcode: не удалось пометить ошибку", markError);
      });
      throw error;
    }
  },
});

export default analyzeMealBarcode;
