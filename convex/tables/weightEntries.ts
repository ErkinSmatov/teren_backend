import { defineTable } from "convex/server";
import { v } from "convex/values";

// Фаза 79, D-01: источник истины истории веса. profiles.data.weight —
// лишь кэш последнего значения.
export const weightEntriesFields = {
  userId: v.id("users"),
  // Вес в кг
  weight: v.number(),
  // Время измерения, мс UTC
  recordedAt: v.number(),
};

export const weightEntries = defineTable(weightEntriesFields).index(
  "byUserIdAndRecordedAt",
  ["userId", "recordedAt"]
);
