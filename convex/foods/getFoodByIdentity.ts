import { getAuthUserId } from "@convex-dev/auth/server";
import { query } from "../_generated/server";
import { findFood, foodKey } from "./foodIdentity";

/** Продукт справочника по ключу, только для вошедших. */
const getFoodByIdentity = query({
  args: { identity: foodKey },
  handler: async (ctx, { identity }) => {
    if ((await getAuthUserId(ctx)) === null) throw new Error("Unauthorized");
    return findFood(ctx, identity);
  },
});

export default getFoodByIdentity;
