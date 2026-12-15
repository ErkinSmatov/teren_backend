import type { EmbeddingModel, LanguageModel } from "ai";
import { google } from "@ai-sdk/google";
import { openrouter } from "@/convex/ai";

/**
 * Настройки ИИ для анализа блюда.
 *
 * Одна мультимодальная модель (картинка + текст) делает три работы:
 * разбирает фото или описание на ингредиенты, сопоставляет их с базой FDC
 * и ставит оценку полезности. Векторы для поиска по базе считает Gemini.
 *
 * Сменить модель: поменять `activeModel`.
 * 2026-08-06: grok-4.1-fast убрали из OpenRouter, перешли на grok-4.3.
 */
const visionModels = {
  grok: "x-ai/grok-4.3",
  geminiFlash: "google/gemini-3-flash-preview",
} as const;

const activeModel: keyof typeof visionModels = "grok";
const visionModel = openrouter.chat(visionModels[activeModel]);

export type AnalyzeMealConfig = {
  /** Низкая температура: нужны стабильные граммы, а не фантазия. */
  temperature: number;
  /** Сколько кандидатов из базы показываем модели на каждый ингредиент. */
  candidatesPerItem: number;
  /** Самая длинная строка, которую принимаем от человека (описание, правка). */
  maxUserInputLength: number;
  imageProcessingModel: LanguageModel;
  candidateSelectionModel: LanguageModel;
  namingModel: LanguageModel;
  embeddingsModel: EmbeddingModel;
};

export const analyzeMealConfig: AnalyzeMealConfig = {
  temperature: 0.2,
  candidatesPerItem: 3,
  maxUserInputLength: 500,
  imageProcessingModel: visionModel,
  candidateSelectionModel: visionModel,
  namingModel: visionModel,
  embeddingsModel: google.textEmbeddingModel("gemini-embedding-001"),
};

/** Как модель должна заполнять одну строку ингредиента. */
const itemFormat = `
Each ingredient is { name, nameRu, grams }:
- name: short generic English name without brands, used only to search the food database. Mention the cooking state when it is obvious: "boiled buckwheat", "pan-fried chicken thigh", "sunflower oil".
- nameRu: the same ingredient in plain Russian for the user, lowercase, no brands or amounts: "boiled buckwheat" → "варёная гречка", "sunflower oil" → "подсолнечное масло".
- grams: whole number of grams of the edible part.`.trim();

/** Общие правила разбора блюда на части. */
const splitRules = `
How to split a meal:
- List every component separately. A soup, salad, sandwich or casserole is never a single item: name its parts (for plov: rice, lamb, carrot, onion, cooking oil).
- Keep a ready-made sauce or dressing as one item, do not split it into its own recipe.
- Add what was almost certainly used in cooking even if you cannot see it: frying oil, butter, breading, batter.
- Skip salt, spices and herbs unless there is a lot of them.
- Leave out bones, peel and other parts that are not eaten.
- If the same ingredient appears twice, merge it and add up the grams.
- Usually 3 to 10 items are enough. Focus on what brings the calories.`.trim();

const mealNameRule =
  "mealName: a short appetizing name of the meal in Russian, 3 to 7 words, ordinary Russian capitalization (only the first word capitalized, e.g. 'Гречка с куриной грудкой'), no brands or amounts.";

export const analyzeMealPrompts = {
  detect: `
You look at a photo of food and work out what is on the plate.

Return JSON { mealName, items }.
${mealNameRule}
${itemFormat}

${splitRules}
- Judge portion size from the photo: plate size, cutlery, how thick the pieces are.
- If something is hidden but the dish clearly contains it, include it with a typical amount.
- If there is no food in the photo, return an empty items list.

Answer with JSON only, no comments.`.trim(),

  detectText: `
You read a person's description of what they ate and work out the ingredients.

Return JSON { mealName, items }.
${mealNameRule}
${itemFormat}

${splitRules}
- Convert stated amounts to grams with ordinary kitchen measures ("2 eggs", "a bowl of soup", "a glass of kefir").
- If no amount is given, assume a normal adult portion.
- Include cooking oil when the dish is fried or the person mentions it.
- If the text does not describe food, return an empty items list.

Answer with JSON only, no comments.`.trim(),

  selectImage: `
You match ingredients found on a meal photo to entries of the USDA FoodData Central (FDC) database.

The conversation contains:
1. the meal photo;
2. the found ingredients as JSON [{ name, grams }];
3. for each ingredient, a few database entries with nutrients per 100 g, one per line:
   fdcId=… | name=… | category=… | protein=…g, fat=…g, carbs=…g, kcal=…

For every ingredient that has entries, pick exactly one fdcId from its own list and, if needed, correct the grams.
Return a JSON array of { inputName, chosenFdcId, grams }:
- inputName: the ingredient name copied exactly as given;
- chosenFdcId: one of the fdcId values listed for that ingredient;
- grams: whole number.

How to choose:
- Pick an entry for the ingredient alone. If oil and breading are separate items, do not pick "breaded fried chicken" for the chicken, or the calories are counted twice.
- Use what the photo shows: colour, texture, cooking method.
- Check grams against the nutrients: fatty foods need fewer grams for the same portion.
- For assumed items like oil or sauce, take the closest plain entry.
- Do not merge, add or rename ingredients and do not invent fdcIds. Skip an ingredient that has no entries.

Answer with the JSON array only.`.trim(),

  selectText: `
You match ingredients from a meal description to entries of the USDA FoodData Central (FDC) database.

The conversation contains:
1. the person's description of the meal;
2. the found ingredients as JSON [{ name, grams }];
3. for each ingredient, a few database entries with nutrients per 100 g, one per line:
   fdcId=… | name=… | category=… | protein=…g, fat=…g, carbs=…g, kcal=…

For every ingredient that has entries, pick exactly one fdcId from its own list and, if needed, correct the grams.
Return a JSON array of { inputName, chosenFdcId, grams }:
- inputName: the ingredient name copied exactly as given;
- chosenFdcId: one of the fdcId values listed for that ingredient;
- grams: whole number.

How to choose:
- Pick an entry for the ingredient alone, not a ready dish that already contains other listed items.
- Follow the description: "boiled egg" and "fried egg" are different entries.
- Keep grams realistic for the described portion.
- Do not merge, add or rename ingredients and do not invent fdcIds. Skip an ingredient that has no entries.

Answer with the JSON array only.`.trim(),

  correct: `
A meal was already analysed, and the person says what is wrong. Rebuild the ingredient list.

You get:
- the meal photo;
- the previous ingredients as JSON [{ name, nameRu, grams }];
- the person's correction, for example "it was turkey, not chicken", "add a piece of bread", "half as much rice".

What to do:
- Replace or remove what the person says is wrong.
- Add what they mention; estimate grams from the photo, or use a normal portion if it is not visible.
- Change amounts they ask to change.
- Keep everything else as it was, unless it contradicts the correction.

Return JSON { mealName, items } for the whole corrected meal.
${mealNameRule}
${itemFormat}

Answer with JSON only, no comments.`.trim(),
};
