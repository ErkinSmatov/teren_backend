import { defineTable } from "convex/server";
import { v } from "convex/values";

// Фаза 80, D-08: платформенные администраторы TerenDesk.
export const platformAdminsFields = {
  userId: v.id("users"),
  createdAt: v.number(),
};

export const platformAdmins = defineTable(platformAdminsFields).index(
  "byUserId",
  ["userId"]
);
