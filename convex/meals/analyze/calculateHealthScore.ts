import { generateObject } from "ai";
import { z } from "zod/v4";
import type { MacrosType, NutrientsType } from "../../tables/mealItems";
import { analyzeMealConfig } from "./analyzeMealConfig";

const healthScorePrompt = `
Rate how healthy a food is on a scale from 1 to 100, using its nutrients per 100 g.

Scale anchors:
- 1-20: mostly sugar, refined flour or trans fats, few useful nutrients (candy, soda, chips).
- 40-60: ordinary everyday food with both pluses and minuses.
- 80-100: whole, nutrient-dense food (vegetables, legumes, fish, plain dairy).

What raises the score: protein, fibre, vitamins and minerals, unsaturated fats.
What lowers it: added sugar, a lot of sodium, saturated and trans fats, empty calories.

Return JSON { score }.`.trim();

const scoreSchema = z.object({ score: z.number().min(1).max(100) });

/** Оценка полезности продукта 1–100 по его нутриентам. */
export default async function calculateHealthScore(food: {
  name: string;
  macros: MacrosType;
  nutrients: NutrientsType;
}): Promise<number> {
  const { object } = await generateObject({
    model: analyzeMealConfig.namingModel,
    temperature: 0,
    output: "object",
    schema: scoreSchema,
    schemaName: "HealthScore",
    schemaDescription: "How healthy the food is, from 1 to 100.",
    system: healthScorePrompt,
    messages: [{ role: "user", content: JSON.stringify(food) }],
  });
  return object.score;
}
