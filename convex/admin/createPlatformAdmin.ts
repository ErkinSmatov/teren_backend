import { v } from "convex/values";
import logError from "@/lib/utils/logError";
import { internalMutation } from "../_generated/server";
import { writeAudit } from "../doctor/gateway";

// Вызывается только вручную: npx convex run admin/createPlatformAdmin:default '{"email":"…"}'.
// Админ сначала регистрируется на сайте (email+пароль+код), затем повышается
// и настраивает TOTP при следующем входе. Единственное место вставки
// platformAdmins: клиентом не вызывается (internal).
export default internalMutation({
  args: { email: v.string() },
  handler: async (ctx, args) => {
    try {
      const email = args.email.trim().toLowerCase();
      const account = await ctx.db
        .query("authAccounts")
        .withIndex("providerAndAccountId", (q) =>
          q.eq("provider", "doctor-password").eq("providerAccountId", email)
        )
        .first();
      if (account === null) throw new Error("Account not found");

      const existing = await ctx.db
        .query("platformAdmins")
        .withIndex("byUserId", (q) => q.eq("userId", account.userId))
        .first();
      if (existing !== null) return existing._id;

      const id = await ctx.db.insert("platformAdmins", {
        userId: account.userId,
        createdAt: Date.now(),
      });
      await writeAudit(ctx, {
        event: "platform_admin_created",
        targetUserId: account.userId,
      });
      return id;
    } catch (error) {
      logError("createPlatformAdmin error", error);
      throw error;
    }
  },
});
