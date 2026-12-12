import { defineTable } from "convex/server";
import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";

const oneOf = <T extends string>(...values: [T, T, ...T[]]) =>
  v.union(...values.map((value) => v.literal(value)));

const experience = oneOf("none", "beginner", "intermediate", "advanced");

/**
 * Ответы анкеты онбординга. Рост в метрах, вес в кг, birthDate — мс UTC,
 * weightChangeRate — кг в неделю.
 */
const onboardingAnswers = v.object({
  measurementSystem: oneOf("metric", "imperial"),
  sex: oneOf("male", "female"),
  birthDate: v.number(),
  height: v.number(),
  weight: v.number(),
  weeklyWorkouts: oneOf("0-2", "3-5", "6+"),
  activityLevel: oneOf("low", "medium", "high"),
  liftingExperience: experience,
  cardioExperience: experience,
  goalTrack: oneOf("biohacking", "glucometer", "weightControl"),
  glucometerType: v.optional(oneOf("diabetes1", "diabetes2", "sugarControl")),
  goal: oneOf("lose", "maintain", "gain"),
  targetWeight: v.number(),
  weightChangeRate: v.number(),
  training: oneOf("none", "lifting", "cardio", "both"),
});

export const profilesFields = {
  userId: v.id("users"),
  /** Дневная норма: калории и БЖУ в граммах. */
  targets: v.object({
    calories: v.number(),
    carbs: v.number(),
    protein: v.number(),
    fat: v.number(),
  }),
  /** Подписка Pro; пишет только сервер (RevenueCat). */
  isPro: v.optional(v.boolean()),
  hasCompletedOnboarding: v.boolean(),
  observerCode: v.optional(v.string()),
  // Опциональные поля: существующие профили не мигрируются, undefined
  // трактуется потребителями как «поле не заполнено» — для времени
  // обновления веса план 69-07 подставляет profile._creationTime,
  // для тумблеров напоминаний — значение по умолчанию true.
  weightUpdatedAt: v.optional(v.number()),
  weighInRemindersEnabled: v.optional(v.boolean()),
  mealRemindersEnabled: v.optional(v.boolean()),
  lastWeighInReminderSentAt: v.optional(v.number()),
  lastMealReminderSentAt: v.optional(v.number()),
  // Фаза 74: undefined = включено / не отправлялось, миграции нет.
  // Тумблер возвратных push RET-01..03.
  retentionRemindersEnabled: v.optional(v.boolean()),
  lastRetentionReminderStage: v.optional(v.number()),
  lastRetentionReminderSentAt: v.optional(v.number()),
  // FOOD-01: не более 2 в локальные сутки.
  foodReminderCounter: v.optional(
    v.object({ dayStartUtcMs: v.number(), count: v.number() }),
  ),
  // Классы C и D вместе: не более 3 в локальные сутки.
  limitedPushCounter: v.optional(
    v.object({ dayStartUtcMs: v.number(), count: v.number() }),
  ),
  // Индексы последних текстов для ротации без повтора подряд.
  lastFoodReminderTextIndex: v.optional(v.number()),
  lastWeighInReminderTextIndex: v.optional(v.number()),
  // Кнопка «Пропускаю» у FOOD-01.
  lastMealSkip: v.optional(
    v.object({
      pointId: v.union(
        v.literal("breakfast"),
        v.literal("lunch"),
        v.literal("dinner"),
      ),
      dayStartUtcMs: v.number(),
    }),
  ),
  // Фаза 79 (решение A1 из 79-RESEARCH, Claude's Discretion): пояс пациента
  // для границ дня агрегатов, смысл как у Date.getTimezoneOffset(). Пишется
  // мутацией profiles.syncTimezone; undefined → fallback на pushTokens, затем 0.
  timezoneOffsetMinutes: v.optional(v.number()),
  /** Ответы анкеты. Нет у тех, кто ещё не прошёл онбординг. */
  data: v.optional(onboardingAnswers),
};

export const profiles = defineTable(profilesFields)
  .index("byUserId", ["userId"])
  .index("byObserverCode", ["observerCode"]);

export type ProfileData = NonNullable<Doc<"profiles">["data"]>;
