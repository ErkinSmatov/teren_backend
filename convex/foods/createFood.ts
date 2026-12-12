import { v } from "convex/values";
import { internalMutation } from "../_generated/server";
import { foodsFields } from "../tables/foods";

/** Новый продукт (сейчас только из Open Food Facts по штрихкоду). */
const createFood = internalMutation({
  args: { food: v.object(foodsFields) },
  handler: (ctx, { food }) => ctx.db.insert("foods", food),
});

export default createFood;
