import { analyzeMealPrompts } from "./analyzeMealConfig";
import { askModelForMeal, type DetectedMeal } from "./detectedMeal";

/** Ингредиенты и название блюда по описанию человека. */
export default function detectMealItemsFromText({
  description,
}: {
  description: string;
}): Promise<DetectedMeal> {
  return askModelForMeal({
    label: "MealFromText",
    system: analyzeMealPrompts.detectText,
    content: [{ type: "text", text: description }],
  });
}
