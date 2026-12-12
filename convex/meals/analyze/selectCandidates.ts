import { generateObject, type ModelMessage } from "ai";
import { z } from "zod/v4";
import { analyzeMealConfig, analyzeMealPrompts } from "./analyzeMealConfig";
import { type DetectedItem, MAX_ITEM_GRAMS } from "./detectedMeal";
import type { Candidate } from "./searchFdcCandidates";

const choiceSchema = z.object({
  inputName: z.string(),
  chosenFdcId: z.number(),
  grams: z.number().int().min(1).max(MAX_ITEM_GRAMS),
});

type Choice = z.infer<typeof choiceSchema>;
type CandidatesByItem = Partial<Record<string, Candidate[]>>;

/** Итог: какой продукт FDC и сколько граммов. */
export type SelectedFood = { fdcId: number; grams: number };

const clampGrams = (grams: number) =>
  Math.min(MAX_ITEM_GRAMS, Math.max(1, Math.round(grams)));

/** Список кандидатов текстом: по строке на продукт, нутриенты на 100 г. */
function describeCandidates(
  items: DetectedItem[],
  candidatesByItem: CandidatesByItem,
): string {
  const blocks = items.map(({ name }) => {
    const candidates = candidatesByItem[name] ?? [];
    if (candidates.length === 0) return `* ${name}: no entries`;
    const lines = candidates.map(
      ({ fdcId, name, category, macroNutrients: m }) =>
        [
          `  - fdcId=${fdcId}`,
          `name=${name}`,
          `category=${category ?? "unknown"}`,
          `protein=${m.protein}g, fat=${m.fat}g, carbs=${m.carbs}g, kcal=${m.calories}`,
        ].join(" | "),
    );
    return [`* ${name}:`, ...lines].join("\n");
  });
  return ["Database entries per ingredient (per 100 g):", ...blocks].join("\n");
}

/**
 * Собирает итоговый список. Модель могла пропустить ингредиент или
 * выбрать чужой fdcId: тогда берём лучшего кандидата и граммы из шага 1.
 * Ингредиент без кандидатов пропускаем.
 */
function resolveChoices(
  items: DetectedItem[],
  candidatesByItem: CandidatesByItem,
  choices: Choice[],
): SelectedFood[] {
  const choiceByName = new Map(
    choices.map((choice) => [choice.inputName.toLowerCase(), choice]),
  );
  const result: SelectedFood[] = [];
  for (const item of items) {
    const candidates = candidatesByItem[item.name] ?? [];
    const choice = choiceByName.get(item.name.toLowerCase());
    const choiceIsValid =
      choice !== undefined &&
      candidates.some((c) => c.fdcId === choice.chosenFdcId);
    if (choiceIsValid) {
      result.push({
        fdcId: choice.chosenFdcId,
        grams: clampGrams(choice.grams),
      });
    } else if (candidates.length > 0) {
      result.push({
        fdcId: candidates[0].fdcId,
        grams: clampGrams(item.grams),
      });
    }
  }
  return result;
}

/**
 * Шаг 2 анализа: модель выбирает для каждого ингредиента один продукт
 * из найденных кандидатов и при необходимости поправляет граммы.
 * Для фото модель снова видит снимок, для текста — описание.
 */
export default async function selectCandidates({
  detectedItems,
  candidatesByItem,
  imageUrl,
  description,
}: {
  detectedItems: DetectedItem[];
  candidatesByItem: CandidatesByItem;
  imageUrl?: string;
  description?: string;
}): Promise<SelectedFood[]> {
  const messages: ModelMessage[] = [];
  if (imageUrl) {
    messages.push({
      role: "user",
      content: [{ type: "image", image: imageUrl }],
    });
  } else if (description) {
    messages.push({
      role: "user",
      content: `Meal description: "${description}"`,
    });
  }
  const found = detectedItems.map(({ name, grams }) => ({ name, grams }));
  messages.push(
    {
      role: "assistant",
      content: `Found ingredients: ${JSON.stringify(found)}`,
    },
    {
      role: "user",
      content: describeCandidates(detectedItems, candidatesByItem),
    },
  );

  const { object: choices } = await generateObject({
    model: analyzeMealConfig.candidateSelectionModel,
    temperature: analyzeMealConfig.temperature,
    output: "array",
    schema: choiceSchema,
    schemaName: "FdcChoices",
    schemaDescription: "One FDC entry and grams for each ingredient.",
    system: imageUrl
      ? analyzeMealPrompts.selectImage
      : analyzeMealPrompts.selectText,
    messages,
  });

  return resolveChoices(detectedItems, candidatesByItem, choices);
}
