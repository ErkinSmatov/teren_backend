import { generateObject, type UserContent } from "ai";
import { z } from "zod/v4";
import logError from "@/lib/utils/logError";
import { analyzeMealConfig } from "./analyzeMealConfig";

/** Самая большая порция одного ингредиента, которую принимаем от модели. */
export const MAX_ITEM_GRAMS = 1500;

/** Ответ модели: название блюда и ингредиенты с граммами. */
export const detectedMealSchema = z.object({
  mealName: z
    .string()
    .describe("Meal name in Russian, 3-7 words, shown to the user"),
  items: z.array(
    z.object({
      name: z
        .string()
        .min(1)
        .describe("Generic English name, used only for the database search"),
      nameRu: z
        .string()
        .min(1)
        .describe("Russian name of the same ingredient, shown to the user"),
      grams: z.number().int().min(1).max(MAX_ITEM_GRAMS),
    }),
  ),
});

export type DetectedMeal = z.infer<typeof detectedMealSchema>;
export type DetectedItem = DetectedMeal["items"][number];

/**
 * Один запрос к модели, который возвращает блюдо целиком.
 * Общий для фото, текста и правки: отличаются только промпт и сообщение.
 */
export async function askModelForMeal({
  label,
  system,
  content,
}: {
  /** Имя для логов и для схемы ответа. */
  label: string;
  system: string;
  content: UserContent;
}): Promise<DetectedMeal> {
  try {
    const { object } = await generateObject({
      model: analyzeMealConfig.imageProcessingModel,
      temperature: analyzeMealConfig.temperature,
      output: "object",
      schema: detectedMealSchema,
      schemaName: label,
      schemaDescription: "Meal name and its ingredients with grams.",
      system,
      messages: [{ role: "user", content }],
    });
    return object;
  } catch (error) {
    logError(`${label}: модель не ответила`, error);
    throw error;
  }
}
