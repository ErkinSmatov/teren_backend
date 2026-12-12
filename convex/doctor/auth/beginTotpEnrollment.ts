import logError from "@/lib/utils/logError";
import { authedMutation } from "../gateway";
import { buildTotpUri, createTotpSecret } from "../../utils/totp";
import { encryptTotpSecret } from "../../utils/totpCrypto";

type BeginResult =
  | { ok: true; uri: string; secretBase32: string }
  | { ok: false; code: "profile_required" | "already_enrolled" };

// Начало настройки TOTP (D-05). Секрет возвращается клиенту один раз и хранится
// только шифрованным. Сброс после подтверждения возможен лишь админом (D-06).
export default authedMutation({
  name: "beginTotpEnrollment",
  args: {},
  handler: async (ctx): Promise<BeginResult> => {
    try {
      const { userId, doctor, isPlatformAdmin } = ctx.gate;
      if (doctor === null && !isPlatformAdmin) {
        return { ok: false, code: "profile_required" };
      }
      const existing = await ctx.db
        .query("doctorTotp")
        .withIndex("byUserId", (q) => q.eq("userId", userId))
        .first();
      if (existing?.confirmedAt !== undefined) {
        return { ok: false, code: "already_enrolled" };
      }
      const account = await ctx.db
        .query("authAccounts")
        .withIndex("userIdAndProvider", (q) =>
          q.eq("userId", userId).eq("provider", "doctor-password")
        )
        .first();
      const label = account?.providerAccountId ?? "doctor";
      const secret = createTotpSecret();
      const enc = await encryptTotpSecret(userId, secret);
      if (existing) {
        await ctx.db.patch(existing._id, { ...enc, lastUsedStep: undefined });
      } else {
        await ctx.db.insert("doctorTotp", { userId, ...enc, createdAt: Date.now() });
      }
      return { ok: true, uri: buildTotpUri(secret, label), secretBase32: secret };
    } catch (error) {
      logError("beginTotpEnrollment error", error);
      throw error;
    }
  },
});
