import { encodeBase64 } from "@oslojs/encoding";
import logError from "../../lib/utils/logError";
import tryCatch from "../../lib/utils/tryCatch";
import { classifyTwilioError, maskPhone, type OtpErrorCode } from "./otpErrors";

const TWILIO_TIMEOUT_MS = 15_000;

type TwilioError = { code?: number; message?: string; more_info?: string };

export type TwilioWhatsAppResult =
  | { ok: true }
  | { ok: false; code: OtpErrorCode };

// Общий запрос в Twilio Verify (WhatsApp, CustomCode): вход пациента и
// подключение пациента врачом. Не бросает; код и полный номер не логируются.
export async function sendTwilioWhatsAppCode(
  phone: string,
  code: string,
): Promise<TwilioWhatsAppResult> {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const verifyServiceSid = process.env.TWILIO_VERIFY_SERVICE_SID;
  const missing = [
    !accountSid && "TWILIO_ACCOUNT_SID",
    !authToken && "TWILIO_AUTH_TOKEN",
    !verifyServiceSid && "TWILIO_VERIFY_SERVICE_SID",
  ].filter(Boolean);
  if (!accountSid || !authToken || !verifyServiceSid) {
    logError(
      "WhatsAppOTP config error",
      new Error(`${missing.join(", ")} is not set`),
    );
    return { ok: false, code: "SERVICE_UNAVAILABLE" };
  }

  const credentials = encodeBase64(
    new TextEncoder().encode(`${accountSid}:${authToken}`),
  );

  // WR-07: не держать action и sendState sending; Twilio Verify обычно отвечает за 1-2 с
  const controller = new AbortController();
  const timer = setTimeout(() => { controller.abort(); }, TWILIO_TIMEOUT_MS);
  try {
    const { data: response, error: fetchError } = await tryCatch(
      fetch(
        `https://verify.twilio.com/v2/Services/${verifyServiceSid}/Verifications`,
        {
          method: "POST",
          headers: {
            Authorization: `Basic ${credentials}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: new URLSearchParams({
            To: phone,
            Channel: "whatsapp",
            CustomCode: code,
          }),
          signal: controller.signal,
        },
      ),
    );
    if (fetchError) {
      const isTimeout = fetchError.name === "AbortError";
      logError(
        isTimeout ? "WhatsAppOTP timeout" : "WhatsAppOTP network error",
        new Error(
          `${fetchError.message.split(phone).join(maskPhone(phone))} ${maskPhone(phone)}`,
        ),
      );
      return { ok: false, code: "UNKNOWN" };
    }

    if (!response.ok) {
      const { data: body } = await tryCatch(
        response.json() as Promise<TwilioError>,
      );
      const message = body?.message ?? "";
      const errorCode = classifyTwilioError(
        response.status,
        body?.code,
        message,
      );
      const isCustomCodeRejected =
        body?.code === 60200 && message.includes("CustomCode");
      const prefix = isCustomCodeRejected
        ? "CUSTOM_CODE_REJECTED: see 72-RESEARCH Open Question 4. "
        : "";
      const safeMessage = message.split(phone).join(maskPhone(phone));
      logError(
        "WhatsAppOTP send error",
        new Error(
          `${prefix}Twilio Verify ${response.status} ${body?.code}: ${safeMessage} ${maskPhone(phone)}`,
        ),
      );
      return { ok: false, code: errorCode };
    }

    return { ok: true };
  } finally {
    clearTimeout(timer);
  }
}
