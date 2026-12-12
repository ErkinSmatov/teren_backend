import { Phone } from "@convex-dev/auth/providers/Phone";
import { ConvexError } from "convex/values";
import logError from "../lib/utils/logError";
import { rateLimiter } from "./rateLimit";
import { getOtpLength } from "../lib/auth/otpLength";
import generateNumericToken from "./utils/otp";
import { type OtpErrorCode, type OtpErrorData } from "./utils/otpErrors";
import { sendTwilioWhatsAppCode } from "./utils/twilioWhatsApp";

const CHANNEL = "whatsapp" as const;

function fail(code: OtpErrorCode): never {
  throw new ConvexError<OtpErrorData>({ code, channel: CHANNEL });
}

export const WhatsAppOTP = Phone({
  id: "whatsapp-otp",
  maxAge: 60 * 15, // 15 minutes
  generateVerificationToken() {
    return Promise.resolve(generateNumericToken(getOtpLength("whatsapp-otp")));
  },
  async sendVerificationRequest({ identifier: phone, token }, ctx) {
    const { ok } = await rateLimiter.limit(ctx, "otpSend", { key: phone });
    if (!ok) fail("RATE_LIMITED");

    const global = await rateLimiter.limit(ctx, "otpSendGlobal");
    if (!global.ok) {
      logError(
        "otpSendGlobal limit reached",
        new Error(`channel ${CHANNEL}`)
      );
      fail("SERVICE_UNAVAILABLE");
    }

    const result = await sendTwilioWhatsAppCode(phone, token);
    if (!result.ok) fail(result.code);
  },
});
