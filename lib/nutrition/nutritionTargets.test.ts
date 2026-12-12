import { readFileSync, existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ageOn, nutritionTargets, type TargetsInput } from "./nutritionTargets";

describe("nutritionTargets", () => {
  it("типичный случай", () => {
    const t = nutritionTargets({
      sex: "male",
      age: 30,
      height: 1.8,
      weight: 80,
      activityLevel: "medium",
      weeklyWorkouts: "3-5",
      training: "both",
      goal: "lose",
      weightChangeRate: 0.5,
      liftingExperience: "intermediate",
      cardioExperience: "beginner",
    });
    expect(t.calories).toBe(t.protein * 4 + t.fat * 9 + t.carbs * 4);
    expect(t.calories).toBeGreaterThan(1600);
    expect(t.protein).toBeGreaterThan(t.fat);
  });

  it("не опускает калории ниже минимума", () => {
    const t = nutritionTargets({
      sex: "female",
      age: 60,
      height: 1.5,
      weight: 45,
      activityLevel: "low",
      weeklyWorkouts: "0-2",
      training: "none",
      goal: "lose",
      weightChangeRate: 1.5,
      liftingExperience: "none",
      cardioExperience: "none",
    });
    expect(t.calories).toBeGreaterThanOrEqual(1195);
  });

  it("возраст считается по дню рождения", () => {
    const today = new Date(2026, 5, 15);
    expect(ageOn(new Date(2000, 5, 15), today)).toBe(26);
    expect(ageOn(new Date(2000, 5, 16), today)).toBe(25);
    expect(ageOn(new Date(2000, 6, 1), today)).toBe(25);
  });

  // Сверка с прежней реализацией на 124 тыс. комбинаций анкеты.
  // Файл создаётся вручную при рефакторинге, в CI его нет.
  const golden = process.env.NUTRITION_GOLDEN ?? "";
  it.runIf(golden !== "" && existsSync(golden))("совпадает с эталоном", () => {
    const rows = JSON.parse(readFileSync(golden, "utf8")) as {
      a: TargetsInput;
      out: unknown;
    }[];
    for (const { a, out } of rows) expect(nutritionTargets(a)).toEqual(out);
  });
});
