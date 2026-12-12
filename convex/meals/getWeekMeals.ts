import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { query } from "../_generated/server";
import {
  assertLocalWeekBounds,
  getLocalWeekDayIndex,
} from "../utils/localWeekBounds";
import { getMealTime } from "@/lib/meals/getMealTime";
import { requireUserId } from "./ownMeal";

/**
 * Блюда недели по дням для главного экрана.
 * dayStartsUtc: 8 границ локальных суток (начало каждого дня и конец недели).
 * В каждом дне новые сверху. URL фото считаем здесь: на клиенте нельзя.
 */
const getWeekMeals = query({
  args: { dayStartsUtc: v.array(v.number()) },
  handler: async (ctx, { dayStartsUtc }) => {
    const userId = await requireUserId(ctx);
    assertLocalWeekBounds(dayStartsUtc);

    const meals = await ctx.db
      .query("meals")
      .withIndex("byUserIdAndEatenAt", (q) =>
        q
          .eq("userId", userId)
          .gte("eatenAt", dayStartsUtc[0])
          .lt("eatenAt", dayStartsUtc[7]),
      )
      .filter((q) => q.neq(q.field("status"), "deleted"))
      .collect();

    const days: Doc<"meals">[][] = [[], [], [], [], [], [], []];
    for (const meal of meals) {
      const day = getLocalWeekDayIndex(dayStartsUtc, getMealTime(meal));
      if (day >= 0) days[day].push(meal);
    }

    return Promise.all(
      days.map((day) =>
        Promise.all(
          day
            .sort((a, b) => getMealTime(b) - getMealTime(a))
            .map(async (meal) => ({
              ...meal,
              photoUrl: meal.photoStorageId
                ? await ctx.storage.getUrl(meal.photoStorageId)
                : null,
            })),
        ),
      ),
    );
  },
});

export default getWeekMeals;
