import { mutation } from "../_generated/server";
import { requireUserId } from "../meals/ownMeal";

/** Одноразовая ссылка для загрузки фото блюда в хранилище Convex. */
const generateUploadUrl = mutation({
  handler: async (ctx): Promise<string> => {
    await requireUserId(ctx);
    return ctx.storage.generateUploadUrl();
  },
});

export default generateUploadUrl;
