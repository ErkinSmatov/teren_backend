import { mutation } from "../_generated/server";
import { requireUserId } from "../meals/ownMeal";
import { profilesFields } from "../tables/profiles";
import { recordWeightEntry } from "../utils/recordWeightEntry";
import { findProfile } from "./ownProfile";

/** Конец анкеты: ответы, норма и отметка «онбординг пройден». */
const completeOnboarding = mutation({
  args: { data: profilesFields.data, targets: profilesFields.targets },
  handler: async (ctx, { data, targets }): Promise<null> => {
    const userId = await requireUserId(ctx);
    const profile = await findProfile(ctx, userId);
    if (profile === null) throw new Error("Profile not found");

    await ctx.db.patch(profile._id, {
      hasCompletedOnboarding: true,
      data,
      targets,
    });
    // Первая точка истории веса (D-01).
    if (data !== undefined) {
      await recordWeightEntry(ctx, userId, data.weight, Date.now());
    }
    return null;
  },
});

export default completeOnboarding;
