import { Id } from "../_generated/dataModel";
import { MutationCtx, QueryCtx } from "../_generated/server";
import { isValidTimezoneOffset } from "@/lib/aggregates/dayKey";

// Решение A1 (Фаза 79): пояс пациента берётся из profiles.timezoneOffsetMinutes
// (syncTimezone при старте приложения), иначе из pushTokens (самая свежая
// строка), иначе 0. Смысл смещения — как у Date.getTimezoneOffset().
export async function resolveUserTimezone(
  ctx: QueryCtx | MutationCtx,
  userId: Id<"users">
): Promise<number> {
  const profile = await ctx.db
    .query("profiles")
    .withIndex("byUserId", (q) => q.eq("userId", userId))
    .first();
  if (
    profile?.timezoneOffsetMinutes !== undefined &&
    isValidTimezoneOffset(profile.timezoneOffsetMinutes)
  ) {
    return profile.timezoneOffsetMinutes;
  }

  const tokens = await ctx.db
    .query("pushTokens")
    .withIndex("byUserId", (q) => q.eq("userId", userId))
    .collect();
  let latest: (typeof tokens)[number] | undefined;
  for (const token of tokens) {
    if (!latest || token.updatedAt > latest.updatedAt) latest = token;
  }
  if (latest && isValidTimezoneOffset(latest.timezoneOffsetMinutes)) {
    return latest.timezoneOffsetMinutes;
  }

  return 0;
}
