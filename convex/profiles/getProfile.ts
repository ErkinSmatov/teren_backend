import { getAuthUserId } from "@convex-dev/auth/server";
import { query } from "../_generated/server";
import { findProfile } from "./ownProfile";

/** Профиль вошедшего пользователя; без входа или профиля — null. */
const getProfile = query({
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    return userId === null ? null : findProfile(ctx, userId);
  },
});

export default getProfile;
