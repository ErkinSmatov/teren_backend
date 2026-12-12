import { v } from "convex/values";
import { mutation } from "../_generated/server";
import { scheduleRecalcForTimes } from "../aggregates/scheduleDayRecalc";
import { getMealTime } from "@/lib/meals/getMealTime";
import { findOwnMeal, requireUserId } from "./ownMeal";

/**
 * Что клиент может поменять у блюда: удалить его или переименовать.
 * Статус обработки, итоги и фото ставит только сервер
 * (updateMealInternal), дату приёма — только createMeal.
 */
const updateMeal = mutation({
  args: {
    id: v.id("meals"),
    meal: v.object({
      status: v.optional(v.literal("deleted")),
      name: v.optional(v.string()),
    }),
  },
  handler: async (ctx, { id, meal }): Promise<null> => {
    const userId = await requireUserId(ctx);
    const existing = await findOwnMeal(ctx, userId, id);
    if (existing === null) throw new Error("Not found");

    await ctx.db.patch(id, meal);
    await scheduleRecalcForTimes(ctx, userId, [getMealTime(existing)]);
    return null;
  },
});

export default updateMeal;
