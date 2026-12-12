import { generateObject } from "ai";
import { z } from "zod/v4";
import { analyzeMealConfig } from "./analyzeMealConfig";

const translationSchema = z.object({
  nameRu: z.string(),
  categoryRu: z.string().optional(),
});

/**
 * Перевод названия и категории продукта FDC на русский.
 * Результат сохраняется в базе, так что переводим каждый продукт один раз.
 */
export default async function translateFood({
  nameEn,
  categoryEn,
}: {
  nameEn: string;
  categoryEn?: string;
}): Promise<{ nameRu: string; categoryRu?: string }> {
  const { object } = await generateObject({
    model: analyzeMealConfig.namingModel,
    temperature: 0,
    output: "object",
    schema: translationSchema,
    schemaName: "FoodNameRu",
    schemaDescription: "Food name and category in Russian.",
    system:
      "Translate a food database entry from English to Russian. " +
      "Use the words people in Russia and Kazakhstan use for food, keep the " +
      "cooking state (raw, boiled, fried). Translate the category only if it " +
      "is given. Return JSON { nameRu, categoryRu }.",
    messages: [
      { role: "user", content: JSON.stringify({ nameEn, categoryEn }) },
    ],
  });
  return { nameRu: object.nameRu, categoryRu: object.categoryRu };
}
