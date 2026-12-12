import { pick } from "convex-helpers";
import { partial } from "convex-helpers/validators";
import { v } from "convex/values";
import { mutation } from "../_generated/server";
import { requireUserId } from "../meals/ownMeal";
import { profilesFields } from "../tables/profiles";
import { recordWeightEntry } from "../utils/recordWeightEntry";
import { isValidTimezoneOffset } from "@/lib/aggregates/dayKey";
import { shouldRecordWeight } from "@/lib/weights/weightEntryRules";
import { findProfile } from "./ownProfile";

/**
 * Поля, которые человек меняет в настройках. Статус Pro, код наблюдателя,
 * счётчики пушей и прочее служебное клиенту недоступны: раньше мутация
 * принимала любое поле профиля, включая isPro.
 */
const editable = pick(profilesFields, [
  "data",
  "targets",
  "weightUpdatedAt",
  "weighInRemindersEnabled",
  "mealRemindersEnabled",
  "retentionRemindersEnabled",
  "timezoneOffsetMinutes",
]);

const updateProfile = mutation({
  args: { profile: v.object(partial(editable)) },
  handler: async (ctx, { profile: changes }): Promise<null> => {
    const userId = await requireUserId(ctx);
    const profile = await findProfile(ctx, userId);
    if (profile === null) throw new Error("Profile not found");

    const offset = changes.timezoneOffsetMinutes;
    if (offset !== undefined && !isValidTimezoneOffset(offset)) {
      throw new Error("Invalid timezone offset");
    }

    // D-01: историю веса пишет сервер (так её пополняют и старые клиенты),
    // время — серверное.
    const weight = changes.data?.weight;
    if (
      weight !== undefined &&
      shouldRecordWeight({
        previous: profile.data?.weight,
        next: weight,
        hasWeightUpdatedAt: changes.weightUpdatedAt !== undefined,
      })
    ) {
      await recordWeightEntry(ctx, userId, weight, Date.now());
    }

    await ctx.db.patch(profile._id, changes);
    return null;
  },
});

export default updateProfile;
