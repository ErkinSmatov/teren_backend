import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalAction, internalQuery } from "../_generated/server";

/** Сколько продуктов страницы уже с вектором. */
export const pageFoodsForCount = internalQuery({
  args: { cursor: v.optional(v.string()), pageSize: v.number() },
  handler: async (
    ctx,
    { cursor, pageSize },
  ): Promise<{ total: number; embedded: number; next: string | null }> => {
    const page = await ctx.db
      .query("foods")
      .paginate({ cursor: cursor ?? null, numItems: pageSize });
    const embedded = page.page.filter(
      (food) => food.hasEmbedding && (food.embedding?.length ?? 0) > 0,
    ).length;
    return {
      total: page.page.length,
      embedded,
      next: page.isDone ? null : page.continueCursor,
    };
  },
});

/**
 * Проверка покрытия векторами всей таблицы продуктов.
 * Запуск: npx convex run utils/countFoodEmbeddings
 */
const countFoodEmbeddings = internalAction({
  handler: async (ctx) => {
    let total = 0;
    let embedded = 0;
    let cursor: string | undefined;

    do {
      const page: { total: number; embedded: number; next: string | null } =
        await ctx.runQuery(
          internal.utils.countFoodEmbeddings.pageFoodsForCount,
          {
            cursor,
            pageSize: 200,
          },
        );
      total += page.total;
      embedded += page.embedded;
      cursor = page.next ?? undefined;
    } while (cursor !== undefined);

    const coverage = total === 0 ? 0 : (embedded / total) * 100;
    console.log(`embeddings: ${embedded}/${total} (${coverage.toFixed(2)}%)`);
    return { embedded, total, coverage };
  },
});

export default countFoodEmbeddings;
