import { Email } from "@convex-dev/auth/providers/Email";
import { Resend as ResendAPI } from "resend";
import generateNumericToken from "./utils/otp";

// WR-04: адрес отправителя без дефолта (D-18), читается при отправке, чтобы
// отсутствие переменной не ломало загрузку модуля auth.
function senderFrom(): string {
  const from = process.env.DOCTOR_EMAIL_FROM;
  if (!from) throw new Error("Не задан DOCTOR_EMAIL_FROM: письмо с кодом не отправлено");
  return from;
}

// Код письма не логируется.
async function sendCode(
  email: string,
  apiKey: string | undefined,
  subject: string,
  text: string,
) {
  const resend = new ResendAPI(apiKey);
  const { error } = await resend.emails.send({
    from: senderFrom(),
    to: [email],
    subject,
    text,
  });
  if (error) {
    throw new Error(JSON.stringify(error));
  }
}

export const ResendDoctorVerify = Email({
  id: "doctor-verify",
  apiKey: process.env.AUTH_RESEND_KEY,
  maxAge: 60 * 15,
  generateVerificationToken() {
    return generateNumericToken(8);
  },
  async sendVerificationRequest({ identifier: email, provider, token }) {
    await sendCode(
      email,
      provider.apiKey,
      "Код подтверждения TerenDesk",
      `Ваш код подтверждения: ${token}. Код действует 15 минут. Если вы не регистрировались в TerenDesk, проигнорируйте письмо.`,
    );
  },
});

export const ResendDoctorReset = Email({
  id: "doctor-reset",
  apiKey: process.env.AUTH_RESEND_KEY,
  maxAge: 60 * 10,
  generateVerificationToken() {
    return generateNumericToken(8);
  },
  async sendVerificationRequest({ identifier: email, provider, token }) {
    await sendCode(
      email,
      provider.apiKey,
      "Сброс пароля TerenDesk",
      `Ваш код для сброса пароля: ${token}. Код действует 10 минут. Если вы не запрашивали сброс, проигнорируйте письмо.`,
    );
  },
});
