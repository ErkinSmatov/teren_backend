import { defineTable } from "convex/server";
import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";

/** Набор числовых полей с одинаковым валидатором. */
const numbers = <K extends string>(...keys: K[]) =>
  v.object(
    Object.fromEntries(keys.map((key) => [key, v.number()])) as Record<
      K,
      ReturnType<typeof v.number>
    >,
  );

/** Калории и БЖУ. */
const macros = numbers("calories", "protein", "fat", "carbs");

/** Оценка полезности (1–100) и то, что показываем рядом с ней. */
const micros = numbers("score", "fiber", "sugar", "sodium");

/** Разложение для экрана «Нутриенты», граммы. */
const nutrients = v.object({
  carbs: numbers("total", "net", "fiber", "sugar"),
  fats: numbers(
    "total",
    "saturated",
    "monounsaturated",
    "polyunsaturated",
    "trans",
    "cholesterol",
  ),
  protein: numbers("total", "leucine", "isoleucine", "valine", "tryptophan"),
  vitamins: numbers("a", "b12", "b9", "c", "d", "e", "k"),
  minerals: numbers(
    "sodium",
    "potassium",
    "magnesium",
    "calcium",
    "iron",
    "zinc",
  ),
  other: numbers("water", "caffeine", "alcohol"),
});

/** Валидаторы итогов, общие с таблицей блюд. */
export const nutritionValidators = { macros, micros, nutrients };

/**
 * Ингредиент блюда: продукт и граммы. Нутриенты на 100 г копируются из
 * продукта при записи, чтобы правки справочника не меняли старые блюда.
 */
export const mealItems = defineTable({
  mealId: v.id("meals"),
  foodId: v.id("foods"),
  grams: v.number(),
  macrosPer100g: macros,
  microsPer100g: micros,
  nutrientsPer100g: nutrients,
}).index("byMealId", ["mealId"]);

export type MacrosType = Doc<"mealItems">["macrosPer100g"];
export type MicrosType = Doc<"mealItems">["microsPer100g"];
export type NutrientsType = Doc<"mealItems">["nutrientsPer100g"];
