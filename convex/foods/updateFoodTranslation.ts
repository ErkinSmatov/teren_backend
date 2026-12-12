import { v } from "convex/values";
import { internalMutation } from "../_generated/server";

/**
 * Сохраняет русское название продукта. Категорию трогаем, только если
 * она есть у продукта: создавать её из перевода нельзя, нет английской.
 */
export const updateFoodTranslation = internalMutation({
  args: {
    id: v.id("foods"),
    nameRu: v.string(),
    categoryRu: v.optional(v.string()),
  },
  handler: async (ctx, { id, nameRu, categoryRu }) => {
    const food = await ctx.db.get(id);
    if (food === null) return;

    const { category } = food;
    await ctx.db.patch(id, {
      name: { en: food.name.en, ru: nameRu },
      category: category && {
        en: category.en,
        ru: categoryRu ?? category.ru,
      },
    });
  },
});

export default updateFoodTranslation;
