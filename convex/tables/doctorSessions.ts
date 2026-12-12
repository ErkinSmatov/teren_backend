import { defineTable } from "convex/server";
import { v } from "convex/values";

// Фаза 80, D-07: факт прохождения 2FA привязан к сессии авторизации.
export const doctorSessionsFields = {
  sessionId: v.id("authSessions"),
  userId: v.id("users"),
  verifiedAt: v.number(),
  expiresAt: v.number(),
};

export const doctorSessions = defineTable(doctorSessionsFields)
  .index("bySessionId", ["sessionId"])
  .index("byUserId", ["userId"]);
