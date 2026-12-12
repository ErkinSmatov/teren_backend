import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

/** Профиль пользователя по индексу byUserId или null. */
export function findProfile(ctx: Pick<QueryCtx, "db">, userId: Id<"users">) {
  return ctx.db
    .query("profiles")
    .withIndex("byUserId", (q) => q.eq("userId", userId))
    .first();
}
