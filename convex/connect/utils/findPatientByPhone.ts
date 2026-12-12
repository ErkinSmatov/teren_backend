import type { QueryCtx, MutationCtx } from "../../_generated/server";
import type { Id } from "../../_generated/dataModel";
import { isDoctorProvider } from "../../utils/authUserLinking";
import testingConfig from "../../../config/testingConfig";

const PATIENT_OTP_PROVIDERS = new Set(["whatsapp-otp", "telegram-otp"]);
const MAX_CANDIDATES = 5;

// Поиск пациента по подтверждённому при входе номеру (D-06). Совпадение
// принимается, только если номер подтверждён OTP: users.phoneVerificationTime
// задан, а у пользователя есть authAccounts whatsapp-otp/telegram-otp с этим
// номером и phoneVerified. «Призрак» (users создан отправкой кода, но вход
// не завершён) и учётки врачей не подходят. Не бросает, номер не логирует.
export async function findPatientByPhone(
  ctx: QueryCtx | MutationCtx,
  phone: string,
  opts: { excludeUserId?: Id<"users"> },
): Promise<Id<"users"> | null> {
  if (phone === testingConfig.reviewerPhone) return null;

  const candidates = await ctx.db
    .query("users")
    .withIndex("phone", (q) => q.eq("phone", phone))
    .filter((q) => q.neq(q.field("phoneVerificationTime"), undefined))
    .take(MAX_CANDIDATES);

  let best: { id: Id<"users">; verifiedAt: number } | null = null;
  for (const user of candidates) {
    if (user._id === opts.excludeUserId) continue;
    const accounts = await ctx.db
      .query("authAccounts")
      .withIndex("userIdAndProvider", (q) => q.eq("userId", user._id))
      .take(20);
    if (accounts.some((a) => isDoctorProvider(a.provider))) continue;
    const owns = accounts.some(
      (a) =>
        PATIENT_OTP_PROVIDERS.has(a.provider) &&
        a.providerAccountId === phone &&
        a.phoneVerified !== undefined,
    );
    if (!owns) continue;
    const verifiedAt = user.phoneVerificationTime ?? 0;
    if (best === null || verifiedAt > best.verifiedAt) {
      best = { id: user._id, verifiedAt };
    }
  }
  return best?.id ?? null;
}
