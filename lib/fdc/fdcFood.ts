import { z } from "zod";

/** Одна запись выгрузки USDA FoodData Central (Foundation, SR Legacy, FNDDS). */
export const fdcFoodSchema = z.object({
  fdcId: z.number(),
  description: z.string(),
  dataType: z.enum(["Foundation", "SR Legacy", "Survey (FNDDS)"]),
  foodCategory: z.object({ description: z.string() }).optional(),
  foodNutrients: z.array(
    z.object({
      amount: z.number().nullish(),
      nutrient: z.object({
        id: z.number(),
        unitName: z.enum(["g", "mg", "µg", "kcal", "kJ", "IU", "sp gr"]),
      }),
    }),
  ),
});

export type FoodItem = z.infer<typeof fdcFoodSchema>;
