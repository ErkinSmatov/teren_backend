import type { ProfileData } from "@/convex/tables/profiles";
import macrosToKcal from "@/lib/utils/macrosToKcal";

/**
 * Дневная норма калорий и БЖУ по данным анкеты.
 *
 * 1. Базовый обмен (BMR) — формула Миффлина — Сан-Жеора.
 * 2. Расход за день = BMR × коэффициент бытовой активности
 *    + тренировки (MET × вес × длительность, в среднем на день недели).
 * 3. Цель: дефицит или профицит от расхода по желаемому темпу
 *    (1 кг жира ≈ 7700 ккал), но не больше 30 % / 20 % от расхода
 *    и не ниже безопасного минимума.
 * 4. Белок — на кг сухой массы (жир оценён по формуле Дойренберга),
 *    жир — доля калорий, но не меньше минимума на кг веса,
 *    углеводы — остаток.
 */
export type TargetsInput = Pick<
  ProfileData,
  | "sex"
  | "height"
  | "weight"
  | "activityLevel"
  | "weeklyWorkouts"
  | "training"
  | "goal"
  | "liftingExperience"
  | "cardioExperience"
  | "weightChangeRate"
> & { age: number };

export type NutritionTargets = {
  calories: number;
  protein: number;
  fat: number;
  carbs: number;
};

type Experience = ProfileData["liftingExperience"];

const KCAL_PER_KG_FAT = 7700;
const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

/** Полных лет на сегодня. */
export function ageOn(birthDate: Date, today = new Date()): number {
  const hadBirthdayThisYear =
    today.getMonth() > birthDate.getMonth() ||
    (today.getMonth() === birthDate.getMonth() &&
      today.getDate() >= birthDate.getDate());
  return (
    today.getFullYear() -
    birthDate.getFullYear() -
    (hadBirthdayThisYear ? 0 : 1)
  );
}

/** Базовый обмен, ккал/сутки. Рост в метрах. */
export function basalMetabolicRate(
  p: Pick<TargetsInput, "sex" | "weight" | "height" | "age">,
) {
  const sexTerm = p.sex === "male" ? 5 : -161;
  return 10 * p.weight + 6.25 * (p.height * 100) - 5 * p.age + sexTerm;
}

/** Бытовая активность без тренировок. */
const DAILY_ACTIVITY_FACTOR: Record<ProfileData["activityLevel"], number> = {
  low: 1.25,
  medium: 1.45,
  high: 1.65,
};

/** Сколько тренировок в неделю в среднем стоит за ответом анкеты. */
const SESSIONS_PER_WEEK: Record<ProfileData["weeklyWorkouts"], number> = {
  "0-2": 1.5,
  "3-5": 4,
  "6+": 6.5,
};

/** Интенсивность (MET) и длительность (мин) тренировки по опыту. */
const WORKOUT: Record<
  "lifting" | "cardio",
  Record<Experience, [number, number]>
> = {
  lifting: {
    none: [2, 0],
    beginner: [3.5, 45],
    intermediate: [5, 60],
    advanced: [6, 70],
  },
  cardio: {
    none: [2.5, 0],
    beginner: [5, 35],
    intermediate: [7, 45],
    advanced: [9, 55],
  },
};

/** ккал за тренировку: MET × 3,5 мл O₂ × вес / 200 × минуты. */
function workoutKcal(
  kind: "lifting" | "cardio",
  experience: Experience,
  weight: number,
) {
  const [met, minutes] = WORKOUT[kind][experience];
  return ((met * 3.5 * weight) / 200) * minutes;
}

/** Силовые и кардио в неделю. При «обоих» силовых примерно 60 %. */
function splitSessions(total: number, training: ProfileData["training"]) {
  switch (training) {
    case "none":
      return { lifting: 0, cardio: 0 };
    case "lifting":
      return { lifting: total, cardio: 0 };
    case "cardio":
      return { lifting: 0, cardio: total };
    case "both": {
      const lifting = Math.round(total * 0.6);
      return { lifting, cardio: total - lifting };
    }
  }
}

/** Тренировки, ккал в среднем на день. */
export function workoutKcalPerDay(p: TargetsInput) {
  const sessions = splitSessions(
    SESSIONS_PER_WEEK[p.weeklyWorkouts],
    p.training,
  );
  const perWeek =
    sessions.lifting * workoutKcal("lifting", p.liftingExperience, p.weight) +
    sessions.cardio * workoutKcal("cardio", p.cardioExperience, p.weight);
  return perWeek / 7;
}

/** Калории на день с учётом цели. */
export function calorieTarget(p: TargetsInput) {
  const bmr = basalMetabolicRate(p);
  const expenditure =
    bmr * DAILY_ACTIVITY_FACTOR[p.activityLevel] + workoutKcalPerDay(p);

  const kgPerWeek = clamp(p.weightChangeRate, 0.1, 1.5);
  const wantedDelta = (kgPerWeek * KCAL_PER_KG_FAT) / 7;
  const delta =
    p.goal === "lose"
      ? -Math.min(wantedDelta, expenditure * 0.3)
      : p.goal === "gain"
        ? Math.min(wantedDelta, expenditure * 0.2)
        : 0;

  const floor = Math.max(p.sex === "male" ? 1600 : 1200, bmr * 1.15);
  return Math.max(floor, expenditure + delta);
}

/** Процент жира по ИМТ, возрасту и полу (Дойренберг), 5–55 %. */
export function bodyFatPercent(
  p: Pick<TargetsInput, "sex" | "weight" | "height" | "age">,
) {
  const bmi = p.weight / (p.height * p.height);
  const estimate =
    1.2 * bmi + 0.23 * p.age - (p.sex === "male" ? 10.8 : 0) - 5.4;
  return clamp(estimate, 5, 55);
}

/** Белок на кг сухой массы: при похудении больше, при наборе меньше. */
const PROTEIN_PER_KG_LEAN: Record<ProfileData["goal"], number> = {
  lose: 2.6,
  maintain: 2.4,
  gain: 2.2,
};
const PROTEIN_TRAINING_BONUS: Record<ProfileData["training"], number> = {
  none: -0.1,
  cardio: 0,
  lifting: 0.1,
  both: 0.1,
};
const MIN_PROTEIN_PER_KG_LEAN = 2;
const MAX_PROTEIN_PER_KG_LEAN = 2.6;

/** Доля калорий из жира и минимум жира на кг веса. */
const FAT_RULE: Record<
  ProfileData["goal"],
  { share: number; minPerKg: number }
> = {
  lose: { share: 0.2, minPerKg: 0.6 },
  maintain: { share: 0.25, minPerKg: 0.8 },
  gain: { share: 0.3, minPerKg: 0.8 },
};

/** БЖУ в граммах под заданные калории. */
export function macroTargets(p: TargetsInput, calories: number) {
  const leanMass = p.weight * (1 - bodyFatPercent(p) / 100);
  const proteinPerKg = clamp(
    PROTEIN_PER_KG_LEAN[p.goal] + PROTEIN_TRAINING_BONUS[p.training],
    MIN_PROTEIN_PER_KG_LEAN,
    MAX_PROTEIN_PER_KG_LEAN,
  );
  const { share, minPerKg } = FAT_RULE[p.goal];
  const minFat = minPerKg * p.weight;

  let protein = proteinPerKg * leanMass;
  let fat = Math.max(minFat, (calories * share) / 9);
  const carbKcal = () => calories - protein * 4 - fat * 9;

  // Если калорий не хватает, сначала режем жир до минимума, потом белок.
  if (carbKcal() < 0) fat = minFat;
  if (carbKcal() < 0) protein = MIN_PROTEIN_PER_KG_LEAN * leanMass;

  return {
    protein: Math.round(protein),
    fat: Math.round(fat),
    carbs: Math.round(Math.max(0, carbKcal() / 4)),
  };
}

/** Итог: калории пересчитаны из округлённых БЖУ, чтобы сходилось. */
export function nutritionTargets(p: TargetsInput): NutritionTargets {
  const macros = macroTargets(p, calorieTarget(p));
  return { calories: macrosToKcal(macros), ...macros };
}
