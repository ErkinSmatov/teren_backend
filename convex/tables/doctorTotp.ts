import { defineTable } from "convex/server";
import { v } from "convex/values";

// Фаза 80: TOTP-секрет врача для 2FA. Секрет хранится только в шифрованном
// виде (AES-GCM): secretCipher и iv в base64. Счётчики ошибок не хранятся:
// блокировку ведёт rateLimiter doctorTotpFail.
export const doctorTotpFields = {
  userId: v.id("users"),
  secretCipher: v.string(),
  iv: v.string(),
  confirmedAt: v.optional(v.number()),
  lastUsedStep: v.optional(v.number()),
  createdAt: v.number(),
};

export const doctorTotp = defineTable(doctorTotpFields).index("byUserId", [
  "userId",
]);
