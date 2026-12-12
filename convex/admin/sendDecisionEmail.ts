import { v } from "convex/values";
import { Resend as ResendAPI } from "resend";
import { internalAction } from "../_generated/server";

// Письмо врачу о решении по заявке. Ссылка берётся из DOCTOR_SITE_URL (D-18),
// переменную SITE_URL Convex Auth не трогаем: ею пользуется приложение.
export default internalAction({
  args: {
    email: v.string(),
    fullName: v.string(),
    decision: v.union(v.literal("verified"), v.literal("rejected")),
  },
  handler: async (_ctx, args) => {
    // WR-04: без дефолтов, чтобы письмо не ушло со ссылкой на чужой домен.
    const from = process.env.DOCTOR_EMAIL_FROM;
    const url = process.env.DOCTOR_SITE_URL;
    if (!from || !url) {
      throw new Error("Не заданы DOCTOR_EMAIL_FROM и DOCTOR_SITE_URL: письмо врачу не отправлено");
    }
    const verified = args.decision === "verified";
    const subject = verified
      ? "Заявка в TerenDesk подтверждена"
      : "Заявка в TerenDesk отклонена";
    const text = verified
      ? `Здравствуйте, ${args.fullName}! Ваша заявка подтверждена. Войдите в кабинет: ${url}`
      : `Здравствуйте, ${args.fullName}! Мы не смогли подтвердить ваши данные. Напишите в поддержку Teren, и мы поможем разобраться.`;
    const resend = new ResendAPI(process.env.AUTH_RESEND_KEY);
    const { error } = await resend.emails.send({ from, to: [args.email], subject, text });
    if (error) throw new Error(JSON.stringify(error));
  },
});
