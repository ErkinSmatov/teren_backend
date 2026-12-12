import { internalQuery } from "../_generated/server";
import { findFood, foodKey } from "./foodIdentity";

/** То же, что getFoodByIdentity, для серверных действий. */
export const getFoodByIdentityInternal = internalQuery({
  args: { identity: foodKey },
  handler: (ctx, { identity }) => findFood(ctx, identity),
});

export default getFoodByIdentityInternal;
