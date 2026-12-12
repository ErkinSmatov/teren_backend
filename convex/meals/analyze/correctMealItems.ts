import { analyzeMealPrompts } from "./analyzeMealConfig";
import {
  askModelForMeal,
  type DetectedItem,
  type DetectedMeal,
} from "./detectedMeal";

/** Новый состав блюда после правки человека («это была индейка»). */
export default function correctMealItems({
  imageUrl,
  previousItems,
  correction,
}: {
  imageUrl: string;
  previousItems: DetectedItem[];
  correction: string;
}): Promise<DetectedMeal> {
  return askModelForMeal({
    label: "CorrectedMeal",
    system: analyzeMealPrompts.correct,
    content: [
      { type: "image", image: imageUrl },
      {
        type: "text",
        text: `Previous ingredients: ${JSON.stringify(previousItems)}`,
      },
      { type: "text", text: `Correction from the person: "${correction}"` },
    ],
  });
}
