import { v } from "convex/values";
import { internalMutation } from "../_generated/server";
import { findProfile } from "./ownProfile";

/** Записывает статус Pro, если он изменился. */
export const updateProStatus = internalMutation({
  args: { isPro: v.boolean(), userId: v.id("users") },
  handler: async (ctx, { isPro, userId }) => {
    const profile = await findProfile(ctx, userId);
    if (profile === null) throw new Error("Profile not found");
    if (profile.isPro !== isPro) await ctx.db.patch(profile._id, { isPro });
  },
});

export default updateProStatus;
