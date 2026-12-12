// Длина кода входа зависит от провайдера: WhatsApp принимает только 6 цифр
// (шаблон authentication, при 4 цифрах Twilio отдаёт 63005), Telegram — 4.
// Файл общий для Convex и приложения, чтобы длина не расходилась.
export const OTP_LENGTH_DEFAULT = 4;

export const OTP_LENGTH_BY_PROVIDER: Record<string, number> = {
  "whatsapp-otp": 6,
  "telegram-otp": 4,
};

export function getOtpLength(provider: string | undefined): number {
  if (!provider) return OTP_LENGTH_DEFAULT;
  return OTP_LENGTH_BY_PROVIDER[provider] ?? OTP_LENGTH_DEFAULT;
}
