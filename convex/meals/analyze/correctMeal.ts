import { getAuthUserId } from "@convex-dev/auth/server";
import { v } from "convex/values";
import { subscriptionConfig } from "@/config/subscriptionConfig";
import logError from "@/lib/utils/logError";
import { api, internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import { action, type ActionCtx } from "../../_generated/server";
import { rateLimiter } from "../../rateLimit";
import { analyzeMealConfig } from "./analyzeMealConfig";
import correctMealItems from "./correctMealItems";
import { processDetectedItems } from "./processDetectedItems";

async function markFailed(
  ctx: ActionCtx,
  mealId: Id<"meals">,
  userId: Id<"users">,
) {
  try {
    await ctx.runMutation(internal.meals.updateMealInternal.default, {
      id: mealId,
      userId,
      meal: { status: "error" },
    });
  } catch (error) {
    logError("correctMeal: не удалось пометить блюдо ошибкой", error);
  }
}

/**
 * «Исправить блюдо» (Pro): человек пишет, что не так, модель пересобирает
 * состав по фото, дальше обычный пайплайн подсчёта.
 */
export const correctMeal = action({
  args: {
    mealId: v.id("meals"),
    correction: v.string(),
  },
  handler: async (ctx, { mealId, correction }) => {
    if (correction.length > analyzeMealConfig.maxUserInputLength) {
      throw new Error("Correction too long");
    }
    const userId = await getAuthUserId(ctx);
    if (userId === null) throw new Error("Unauthorized");

    const profile = await ctx.runQuery(api.profiles.getProfile.default);
    if (subscriptionConfig.isMonetizationEnabled && !profile?.isPro) {
      throw new Error("Pro subscription required");
    }
    await rateLimiter.limit(ctx, "aiFeatures", { key: userId, throws: true });

    const found = await ctx.runQuery(api.meals.getMeal.default, { mealId });
    if (found === null) throw new Error("Meal not found");
    const { meal, mealItems } = found;
    if (!meal.photoStorageId) throw new Error("Meal has no photo");

    await ctx.runMutation(internal.meals.updateMealInternal.default, {
      id: mealId,
      userId,
      meal: { status: "processing" },
    });

    try {
      const imageUrl = await ctx.storage.getUrl(meal.photoStorageId);
      if (imageUrl === null) throw new Error("Image not found");

      const previousItems = mealItems.map(({ food, grams }) => {
        const name = food?.name.en ?? "unknown food";
        return { name, nameRu: food?.name.ru ?? name, grams };
      });
      const corrected = await correctMealItems({
        imageUrl,
        previousItems,
        correction,
      });
      await processDetectedItems({
        ctx,
        mealId,
        userId,
        mealName: corrected.mealName,
        detectedItems: corrected.items,
        imageUrl,
      });
    } catch (error) {
      logError("correctMeal", error);
      await markFailed(ctx, mealId, userId);
      throw error;
    }
  },
});
