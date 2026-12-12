import { v } from "convex/values";
import { internalMutation } from "../_generated/server";
import { ensureProfile } from "../profiles/defaultProfile";
import testingConfig from "../../config/testingConfig";

/** Пользователь ревьюера App Store с тестовым номером (провайдер "phone-review"). */
const getOrCreateReviewerPhoneUser = internalMutation({
  args: { phone: v.string() },
  handler: async (ctx, { phone }) => {
    if (phone !== testingConfig.reviewerPhone) throw new Error("Invalid phone");

    const existing = await ctx.db
      .query("users")
      .withIndex("phone", (q) => q.eq("phone", phone))
      .first();
    const userId =
      existing?._id ??
      (await ctx.db.insert("users", {
        phone,
        phoneVerificationTime: Date.now(),
      }));
    await ensureProfile(ctx, userId);
    return userId;
  },
});

export default getOrCreateReviewerPhoneUser;
