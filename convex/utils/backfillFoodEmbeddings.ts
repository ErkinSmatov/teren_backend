import { google } from "@ai-sdk/google";
import { embedMany } from "ai";
import { v } from "convex/values";
import { internal } from "../_generated/api";
import {
  internalAction,
  internalMutation,
  internalQuery,
} from "../_generated/server";
import l2Normalize from "../../lib/utils/l2Normalize";

const BATCH = 100;

/** Текст, по которому ищется продукт: название и категория FDC. */
const searchText = (name: string, category?: string) =>
  category ? `${name}. Category: ${category}` : name;

/** Следующая пачка продуктов без вектора. */
export const nextFoodsToEmbed = internalQuery({
  args: { limit: v.number() },
  handler: async (ctx, { limit }) => {
    const foods = await ctx.db
      .query("foods")
      .withIndex("byHasEmbedding", (q) => q.eq("hasEmbedding", false))
      .take(limit);
    return foods.map((food) => ({
      _id: food._id,
      text: searchText(food.name.en, food.category?.en),
    }));
  },
});

export const saveEmbedding = internalMutation({
  args: { id: v.id("foods"), embedding: v.array(v.float64()) },
  handler: async (ctx, { id, embedding }) => {
    await ctx.db.patch(id, { embedding, hasEmbedding: true });
  },
});

/**
 * Досчитывает векторы для продуктов без них (после импорта FDC).
 * Запуск: npx convex run utils/backfillFoodEmbeddings
 * Параметры векторов должны совпадать с поиском (searchFdcCandidates),
 * только taskType у документов RETRIEVAL_DOCUMENT.
 */
const backfillFoodEmbeddings = internalAction({
  handler: async (ctx) => {
    let processed = 0;
    let batches = 0;
    let tokens = 0;

    for (;;) {
      const foods = await ctx.runQuery(
        internal.utils.backfillFoodEmbeddings.nextFoodsToEmbed,
        { limit: BATCH },
      );
      if (foods.length === 0) break;

      const { embeddings, usage } = await embedMany({
        model: google.textEmbeddingModel("gemini-embedding-001"),
        values: foods.map((food) => food.text),
        providerOptions: {
          google: { taskType: "RETRIEVAL_DOCUMENT", outputDimensionality: 768 },
        },
      });
      if (embeddings.length !== foods.length) {
        throw new Error(
          `Expected ${foods.length} embeddings, got ${embeddings.length}`,
        );
      }

      await Promise.all(
        foods.map((food, i) =>
          ctx.runMutation(internal.utils.backfillFoodEmbeddings.saveEmbedding, {
            id: food._id,
            embedding: l2Normalize(embeddings[i]),
          }),
        ),
      );

      processed += foods.length;
      batches += 1;
      tokens += usage.tokens;
      console.log(`batch ${batches}: ${processed} foods, ${tokens} tokens`);
    }

    return { processed, batches };
  },
});

export default backfillFoodEmbeddings;
