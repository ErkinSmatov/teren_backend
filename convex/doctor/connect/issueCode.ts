import { v } from "convex/values";
import { internalMutation } from "../../_generated/server";
import { getOtpLength } from "../../../lib/auth/otpLength";
import generateNumericToken from "../../utils/otp";
import { hashConnectCode } from "../../connect/utils/codeHash";

const CODE_TTL_MS = 10 * 60 * 1000;

// Выдача кода: открытый код возвращается только результатом runMutation
// в sendCode (R-1), в базу и в args scheduler он не попадает.
export default internalMutation({
  args: {
    connectionId: v.id("phoneConnections"),
    generation: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.connectionId);
    if (row?.status !== "awaiting_code" || !row.phone) {
      return null;
    }
    // WR-01: устаревшая отправка не трогает действующий код.
    if ((row.sendGeneration ?? 0) !== (args.generation ?? 0)) return null;
    const code = generateNumericToken(getOtpLength("whatsapp-otp"));
    const codeHash = await hashConnectCode(row._id, code);
    if (codeHash === null) {
      // Нет секрета: код не выдаём и в Twilio не отправляем.
      await ctx.db.patch(row._id, {
        sendState: "failed",
        sendError: "SERVICE_UNAVAILABLE",
        codeHash: undefined,
        codeExpiresAt: undefined,
      });
      return null;
    }
    await ctx.db.patch(row._id, {
      codeHash,
      codeExpiresAt: Date.now() + CODE_TTL_MS,
      attempts: 0,
    });
    return { phone: row.phone, code };
  },
});
