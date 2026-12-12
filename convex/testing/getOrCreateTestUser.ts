import { v } from "convex/values";
import { internalMutation } from "../_generated/server";
import { ensureProfile } from "../profiles/defaultProfile";
import testingConfig from "../../config/testingConfig";

/**
 * Пользователь общего тестового аккаунта (провайдер "password").
 * Внутренняя: раньше была публичной и принимала пароль напрямую.
 */
const getOrCreateTestUser = internalMutation({
  args: { email: v.string() },
  handler: async (ctx, { email }) => {
    if (email !== testingConfig.testEmail)
      throw new Error("Invalid credentials");

    const existing = await ctx.db
      .query("users")
      .withIndex("email", (q) => q.eq("email", email))
      .first();
    const userId = existing?._id ?? (await ctx.db.insert("users", { email }));
    await ensureProfile(ctx, userId);
    return userId;
  },
});

export default getOrCreateTestUser;
