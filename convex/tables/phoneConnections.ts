import { defineTable } from "convex/server";
import { v } from "convex/values";

// Фаза 81: ожидающие подключения пациента по номеру (путь А).
// Открытый код и номер в аудит и логи не попадают; полный номер (phone)
// удаляется при конвертации в observerLinks, истечении и отмене (R-3, D-08).
// Код хранится только как codeHash (HMAC-SHA-256 с CONNECT_HASH_SECRET от `${connectionId}:${code}`).
export const phoneConnectionStatusValidator = v.union(
  v.literal("awaiting_code"),
  v.literal("awaiting_install"),
  v.literal("awaiting_patient"),
  v.literal("expired"),
);

export const phoneConnectionSendStateValidator = v.union(
  v.literal("sending"),
  v.literal("sent"),
  v.literal("failed"),
);

export const phoneConnectionsFields = {
  doctorUserId: v.id("users"),
  // E.164; удаляется при конвертации в observerLinks, истечении, отмене.
  phone: v.optional(v.string()),
  // "+7 *** ***-45-67"; живёт до активации/отмены/истечения.
  phoneMasked: v.string(),
  status: phoneConnectionStatusValidator,
  sendState: phoneConnectionSendStateValidator,
  // OtpErrorCode из convex/utils/otpErrors.ts
  sendError: v.optional(v.string()),
  // HMAC-SHA-256 (CONNECT_HASH_SECRET) от `${connectionId}:${code}`; открытый код не хранится нигде.
  codeHash: v.optional(v.string()),
  // Выдача + 10 минут.
  codeExpiresAt: v.optional(v.number()),
  // Неверные вводы текущего кода, максимум 5.
  attempts: v.number(),
  createdAt: v.number(),
  confirmedAt: v.optional(v.number()),
  // awaiting_code: +1 сутки; awaiting_install: confirmedAt + 30 дней;
  // awaiting_patient: конвертация + PENDING_EXPIRY_MS; expired: + 7 дней показа.
  expiresAt: v.number(),
  linkId: v.optional(v.id("observerLinks")),
  // Номер текущей отправки кода (WR-01); результаты прежних поколений игнорируются.
  sendGeneration: v.optional(v.number()),
};

export const phoneConnections = defineTable(phoneConnectionsFields)
  .index("byDoctorUserId", ["doctorUserId"])
  .index("byDoctorUserIdAndPhone", ["doctorUserId", "phone"])
  .index("byPhone", ["phone"])
  .index("byLinkId", ["linkId"])
  .index("byStatusAndExpiresAt", ["status", "expiresAt"]);
