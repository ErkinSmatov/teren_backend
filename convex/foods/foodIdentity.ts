import { v, type Infer } from "convex/values";
import type { QueryCtx } from "../_generated/server";

/** Ключ продукта: номер в FDC или штрихкод в Open Food Facts. */
export const foodKey = v.union(
  v.object({ source: v.literal("fdc"), id: v.number() }),
  v.object({ source: v.literal("off"), id: v.string() }),
);

export type FoodKey = Infer<typeof foodKey>;

/** Продукт по ключу или null. Индекс по (source, id). */
export function findFood(ctx: Pick<QueryCtx, "db">, key: FoodKey) {
  return ctx.db
    .query("foods")
    .withIndex("byIdentitySourceId", (q) =>
      q.eq("identity.source", key.source).eq("identity.id", key.id),
    )
    .first();
}
