import { partial } from "convex-helpers/validators";
import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { internalMutation } from "../_generated/server";
import { foodsFields } from "../tables/foods";
import { findFood } from "./foodIdentity";

type NewFood = Omit<Doc<"foods">, "_id" | "_creationTime">;

/** Новому продукту нужны все обязательные поля таблицы. */
const isComplete = (doc: Partial<NewFood>): doc is NewFood =>
  doc.identity !== undefined &&
  doc.name !== undefined &&
  doc.macroNutrients !== undefined &&
  doc.nutrients !== undefined &&
  doc.hasEmbedding !== undefined;

/**
 * Пачка продуктов из импорта FDC: известные обновляются, новые
 * добавляются. Документ без ключа или неполный новый пропускается.
 */
const upsertFoods = internalMutation({
  args: { docs: v.array(partial(v.object(foodsFields))) },
  handler: async (ctx, { docs }) => {
    const counts = { inserted: 0, updated: 0 };
    for (const doc of docs) {
      if (doc.identity === undefined) continue;
      const existing = await findFood(ctx, doc.identity);
      if (existing !== null) {
        await ctx.db.patch(existing._id, doc);
        counts.updated++;
      } else if (isComplete(doc)) {
        await ctx.db.insert("foods", doc);
        counts.inserted++;
      }
    }
    return counts;
  },
});

export default upsertFoods;
