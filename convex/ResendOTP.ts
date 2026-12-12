import { Email } from "@convex-dev/auth/providers/Email";
import { Resend } from "resend";
import generateNumericToken from "./utils/otp";

const CODE_TTL_SECONDS = 15 * 60;

/** Вход по коду на email (письмо через Resend). Код из 4 цифр, 15 минут. */
export const ResendOTP = Email({
  id: "resend-otp",
  apiKey: process.env.AUTH_RESEND_KEY,
  maxAge: CODE_TTL_SECONDS,
  generateVerificationToken: () => generateNumericToken(4),
  async sendVerificationRequest({ identifier, provider, token }) {
    const { error } = await new Resend(provider.apiKey).emails.send({
      from: "TerenAI <sign-in@terenaiapp.com>",
      to: [identifier],
      subject: "Вход в TerenAI",
      text: `Ваш код: ${token}`,
    });
    if (error) throw new Error(`Resend: ${JSON.stringify(error)}`);
  },
});
