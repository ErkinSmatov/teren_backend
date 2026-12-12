import { analyzeMealPrompts } from "./analyzeMealConfig";
import { askModelForMeal, type DetectedMeal } from "./detectedMeal";

export type { DetectedItem, DetectedMeal } from "./detectedMeal";

/** Ингредиенты и название блюда по фото. */
export default function detectMealItems({
  imageUrl,
}: {
  imageUrl: string;
}): Promise<DetectedMeal> {
  return askModelForMeal({
    label: "MealFromPhoto",
    system: analyzeMealPrompts.detect,
    content: [{ type: "image", image: imageUrl }],
  });
}
