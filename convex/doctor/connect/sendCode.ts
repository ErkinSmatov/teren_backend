import { v } from "convex/values";
import { internal } from "../../_generated/api";
import { internalAction } from "../../_generated/server";
import logError from "../../../lib/utils/logError";
import { maskPhone } from "../../utils/otpErrors";
import { sendTwilioWhatsAppCode } from "../../utils/twilioWhatsApp";

// Отправка кода подключения в WhatsApp. Код живёт только в памяти действия.
// generation (WR-01): результаты устаревших отправок игнорируются мутациями.
export default internalAction({
  args: {
    connectionId: v.id("phoneConnections"),
    generation: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const issued = await ctx.runMutation(
      internal.doctor.connect.issueCode.default,
      { connectionId: args.connectionId, generation: args.generation },
    );
    if (issued === null) return null;
    let delivered = false;
    try {
      const result = await sendTwilioWhatsAppCode(issued.phone, issued.code);
      delivered = result.ok;
      await ctx.runMutation(internal.doctor.connect.applySendResult.default, {
        connectionId: args.connectionId,
        generation: args.generation,
        ...(result.ok
          ? { sendState: "sent" as const }
          : { sendState: "failed" as const, sendError: result.code }),
      });
    } catch {
      // Текст исключения не логируем: он может содержать номер.
      logError(
        "connect sendCode failed",
        new Error(`pipeline error ${maskPhone(issued.phone)}`),
      );
      try {
        // Доставленный код не помечаем failed: повторяем запись "sent".
        await ctx.runMutation(internal.doctor.connect.applySendResult.default, {
          connectionId: args.connectionId,
          generation: args.generation,
          ...(delivered
            ? { sendState: "sent" as const }
            : { sendState: "failed" as const, sendError: "UNKNOWN" }),
        });
      } catch {
        logError(
          "connect sendCode result retry failed",
          new Error(`pipeline error ${maskPhone(issued.phone)}`),
        );
      }
    }
    return null;
  },
});
