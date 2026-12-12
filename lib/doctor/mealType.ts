// Чистый модуль без convex. Тип приёма пищи выводится по локальному часу
// пациента (D-05). Русские подписи делает TerenDesk.
import {
  MEAL_REMINDER_POINTS,
  getLocalParts,
} from "../notifications/reminderSchedule";

export type MealType = "breakfast" | "lunch" | "dinner" | "snack";

// По умолчанию, ждёт утверждения: окно слота = час слота -2 ч (включительно)
// до часа слота +2 ч (исключительно).
export const MEAL_TYPE_HALF_WINDOW_HOURS = 2;

export const MEAL_TYPE_WINDOWS: {
  type: Exclude<MealType, "snack">;
  fromHour: number;
  toHour: number;
}[] = MEAL_REMINDER_POINTS.map((point) => ({
  type: point.id,
  fromHour: point.hour - MEAL_TYPE_HALF_WINDOW_HOURS,
  toHour: point.hour + MEAL_TYPE_HALF_WINDOW_HOURS,
}));

// timezoneOffsetMinutes — результат Date.getTimezoneOffset() (Алматы = -300).
export function mealTypeFor(
  eatenAtMs: number,
  timezoneOffsetMinutes: number
): MealType {
  const { minutesSinceLocalMidnight } = getLocalParts(
    eatenAtMs,
    timezoneOffsetMinutes
  );
  for (const window of MEAL_TYPE_WINDOWS) {
    if (
      minutesSinceLocalMidnight >= window.fromHour * 60 &&
      minutesSinceLocalMidnight < window.toHour * 60
    ) {
      return window.type;
    }
  }
  return "snack";
}
