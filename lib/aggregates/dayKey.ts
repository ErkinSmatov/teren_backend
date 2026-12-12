// Чистый модуль без convex/server и react-native.
//
// Ключ дня — строка YYYY-MM-DD в локальном поясе пациента. Смещение пояса —
// в минутах в смысле Date.getTimezoneOffset() (localMs = utcMs - offset*60000).
import { localDayBoundaries } from "@/convex/utils/localDayBoundaries";

const dayMs = 24 * 60 * 60 * 1000;

export function localDateKey(ms: number, timezoneOffsetMinutes: number): string {
  return localDayBoundaries(ms, timezoneOffsetMinutes).dateString;
}

export function localDayRangeFromKey(
  date: string,
  timezoneOffsetMinutes: number
): { startUtc: number; endUtc: number } {
  const startUtc = Date.parse(date + "T00:00:00Z") + timezoneOffsetMinutes * 60_000;
  return { startUtc, endUtc: startUtc + dayMs };
}

export function isValidDateKey(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = Date.parse(date + "T00:00:00Z");
  if (!Number.isFinite(parsed)) return false;
  return new Date(parsed).toISOString().slice(0, 10) === date;
}

// Границы совпадают с валидацией токена push (-840..840, целое).
export function isValidTimezoneOffset(offset: number): boolean {
  return Number.isInteger(offset) && offset >= -840 && offset <= 840;
}
