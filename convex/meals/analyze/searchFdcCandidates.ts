import { embedMany } from "ai";
import { v } from "convex/values";
import { internal } from "../../_generated/api";
import { type ActionCtx, internalQuery } from "../../_generated/server";
import type { MacrosType } from "@/convex/tables/mealItems";
import l2Normalize from "@/lib/utils/l2Normalize";
import macrosToKcal from "@/lib/utils/macrosToKcal";
import { analyzeMealConfig } from "./analyzeMealConfig";
import type { DetectedItem } from "./detectedMeal";

/** Продукт из базы FDC, похожий на найденный ингредиент. */
export type Candidate = {
  fdcId: number;
  name: string;
  category: string | null;
  macroNutrients: MacrosType;
  /** Близость к запросу: чем больше, тем похожее. */
  score: number;
};

/** Превращает найденные векторным поиском документы в кандидатов. */
export const loadCandidates = internalQuery({
  args: {
    hits: v.array(v.object({ _id: v.id("foods"), _score: v.number() })),
  },
  handler: async (ctx, { hits }): Promise<Candidate[]> => {
    const candidates: Candidate[] = [];
    for (const hit of hits) {
      const food = await ctx.db.get(hit._id);
      // Поиск фильтрует по FDC, так что другие источники сюда не попадут.
      if (food?.identity.source !== "fdc") continue;
      candidates.push({
        fdcId: food.identity.id,
        name: food.name.en,
        category: food.category?.en ?? null,
        macroNutrients: {
          ...food.macroNutrients,
          calories: macrosToKcal(food.macroNutrients),
        },
        score: hit._score,
      });
    }
    return candidates;
  },
});

/**
 * Для каждого ингредиента ищет похожие продукты в базе FDC.
 *
 * Английские названия превращаются в векторы (Gemini), затем векторный
 * поиск по таблице foods. Берём с запасом и оставляем лучших.
 * Ключ результата — английское название ингредиента.
 */
export default async function searchFdcCandidates({
  ctx,
  detectedItems,
}: {
  ctx: ActionCtx;
  detectedItems: DetectedItem[];
}): Promise<Record<string, Candidate[]>> {
  const { candidatesPerItem, embeddingsModel } = analyzeMealConfig;
  const names = detectedItems.map((item) => item.name);

  const { embeddings } = await embedMany({
    model: embeddingsModel,
    values: names,
    providerOptions: {
      // Такие же параметры, как у векторов в базе (backfillFoodEmbeddings).
      google: { taskType: "RETRIEVAL_QUERY", outputDimensionality: 768 },
    },
  });

  const perItem = await Promise.all(
    embeddings.map(async (embedding) => {
      const hits = await ctx.vectorSearch("foods", "byEmbedding", {
        vector: l2Normalize(embedding),
        limit: candidatesPerItem * 2,
        filter: (q) => q.eq("identity.source", "fdc"),
      });
      const candidates = await ctx.runQuery(
        internal.meals.analyze.searchFdcCandidates.loadCandidates,
        { hits },
      );
      return candidates
        .sort((a, b) => b.score - a.score)
        .slice(0, candidatesPerItem);
    }),
  );

  return Object.fromEntries(names.map((name, i) => [name, perItem[i]]));
}
