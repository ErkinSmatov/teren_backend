import { defineTable } from "convex/server";
import { v } from "convex/values";

// Фаза 79, D-10: очередь дебаунса пересчёта дневных агрегатов.
// Наличие строки = пересчёт дня уже запланирован. scheduledAt нужен, чтобы
// зависшая строка (упавший пересчёт) не блокировала будущие пересчёты.
export const aggregateRecalcQueueFields = {
  userId: v.id("users"),
  date: v.string(),
  scheduledAt: v.number(),
};

export const aggregateRecalcQueue = defineTable(
  aggregateRecalcQueueFields
).index("byUserIdAndDate", ["userId", "date"]);
