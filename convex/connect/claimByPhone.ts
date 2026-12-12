import { v } from "convex/values";
import { internalMutation } from "../_generated/server";
import { writeAudit } from "../doctor/gateway";
import { findPatientByPhone } from "./utils/findPatientByPhone";
import { convertConnection } from "./utils/convertConnection";
import logError from "@/lib/utils/logError";

const MAX_ROWS = 20;

// Сопоставление ожидающих подключений с пациентом при входе по номеру
// (D-07, D-13). Идемпотентно: после конвертации phone удаляется, строка
// больше не находится по byPhone. Не бросает, номер не логирует.
const claimByPhone = internalMutation({
  args: { userId: v.id("users") },
  handler: async (ctx, { userId }): Promise<{ claimed: number }> => {
    let claimed = 0;
    try {
      const user = await ctx.db.get(userId);
      const phone = user?.phone;
      if (
        user === null ||
        typeof phone !== "string" ||
        user.phoneVerificationTime === undefined
      ) {
        return { claimed: 0 };
      }

      // Подтверждённый владелец номера и не врач (T-81-08-01).
      const owner = await findPatientByPhone(ctx, phone, {});
      if (owner !== userId) return { claimed: 0 };

      const now = Date.now();
      const rows = await ctx.db
        .query("phoneConnections")
        .withIndex("byPhone", (q) => q.eq("phone", phone))
        .take(MAX_ROWS);

      for (const row of rows) {
        if (row.status !== "awaiting_install" || row.expiresAt <= now) continue;
        const result = await convertConnection(ctx, row, userId, now);
        if (result === "awaiting_patient") {
          claimed += 1;
          await writeAudit(ctx, {
            event: "connect_matched",
            targetUserId: userId,
            meta: { fn: "connect/claimByPhone" },
          });
        }
      }
      return { claimed };
    } catch (error) {
      // Сбой сопоставления не должен ломать вход пациента.
      logError("claimByPhone error", error);
      return { claimed };
    }
  },
});

export default claimByPhone;
