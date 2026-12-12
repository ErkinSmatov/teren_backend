import { partial } from "convex-helpers/validators";
import { v } from "convex/values";
import { internal } from "../_generated/api";
import { action } from "../_generated/server";
import { foodsFields } from "../tables/foods";

/**
 * Точка входа скрипта импорта FDC (scripts/importFdcData.ts).
 * Доступ по секрету INGEST_TOKEN из переменных деплоймента.
 */
export const ingestFdcFoods = action({
  args: {
    token: v.string(),
    docs: v.array(partial(v.object(foodsFields))),
  },
  handler: async (
    ctx,
    { token, docs },
  ): Promise<{ inserted: number; updated: number }> => {
    const secret = process.env.INGEST_TOKEN;
    if (!secret || token !== secret) throw new Error("Unauthorized");
    return ctx.runMutation(internal.foods.upsertFoods.default, { docs });
  },
});

export default ingestFdcFoods;
