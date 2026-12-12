import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

/**
 * Норма до прохождения анкеты: средние значения для взрослого,
 * 200 г углеводов, 150 г белка, 80 г жира (2120 ккал).
 */
const STARTER_MACROS = { carbs: 200, protein: 150, fat: 80 };

/** Поля нового профиля без userId. */
export const NEW_PROFILE = {
  targets: {
    calories:
      STARTER_MACROS.carbs * 4 +
      STARTER_MACROS.protein * 4 +
      STARTER_MACROS.fat * 9,
    ...STARTER_MACROS,
  },
  isPro: false,
  hasCompletedOnboarding: false,
} satisfies Omit<Doc<"profiles">, "_id" | "_creationTime" | "userId">;

/** Создаёт профиль, если у пользователя его ещё нет. */
export async function ensureProfile(
  ctx: Pick<MutationCtx, "db">,
  userId: Id<"users">,
) {
  const existing = await ctx.db
    .query("profiles")
    .withIndex("byUserId", (q) => q.eq("userId", userId))
    .first();
  if (existing === null)
    await ctx.db.insert("profiles", { userId, ...NEW_PROFILE });
}
