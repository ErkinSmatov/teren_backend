import { internalQuery } from "../_generated/server";
import { v } from "convex/values";
import logError from "@/lib/utils/logError";

// Временная служебная функция проверки полноты бэкфилла между деплоями A и B
// (фаза 79). Запуск: `npx convex run bloodPressure/countWithoutRecordedAt '{}'`,
// далее с `{"cursor": "<continueCursor>"}` до `isDone: true` (с `--prod` для
// прода). internalQuery недоступна клиенту, возвращает только счётчики.
const countWithoutRecordedAt = internalQuery({
  args: {
    cursor: v.optional(v.union(v.string(), v.null())),
    numItems: v.optional(v.number()),
  },
  handler: async (ctx, { cursor, numItems }) => {
    try {
      const { page, isDone, continueCursor } = await ctx.db
        .query("bloodPressureReadings")
        .paginate({
          cursor: cursor ?? null,
          numItems: Math.min(numItems ?? 1000, 4000),
        });

      return {
        scanned: page.length,
        // поле обязательное (шаг 2); счётчик остаётся для проверки данных до деплоя на prod
        // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
        missing: page.filter((r) => r.recordedAt === undefined).length,
        isDone,
        continueCursor,
      };
    } catch (error) {
      logError("countWithoutRecordedAt error", error);
      throw error;
    }
  },
});

export default countWithoutRecordedAt;
