import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { mutation } from "../_generated/server";
import { scheduleRecalcForTimes } from "../aggregates/scheduleDayRecalc";
import { resolveEatenAt } from "../utils/resolveEatenAt";
import { requireUserId } from "./ownMeal";

/**
 * Пустое блюдо, которое потом заполнит анализ.
 * eatenAt проверяется здесь: в будущее записать нельзя.
 */
const createMeal = mutation({
  args: {
    status: v.optional(v.union(v.literal("pending"), v.literal("processing"))),
    photoStorageId: v.optional(v.id("_storage")),
    eatenAt: v.optional(v.number()),
  },
  handler: async (ctx, args): Promise<Id<"meals">> => {
    const userId = await requireUserId(ctx);
    const eatenAt = resolveEatenAt(args.eatenAt, Date.now());
    const mealId = await ctx.db.insert("meals", {
      userId,
      status: args.status ?? "pending",
      photoStorageId: args.photoStorageId,
      eatenAt,
    });
    await scheduleRecalcForTimes(ctx, userId, [eatenAt]);
    return mealId;
  },
});

export default createMeal;
