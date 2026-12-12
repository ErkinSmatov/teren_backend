// Чистый модуль без зависимостей от convex/react-native.
//
// D-06: дроссель журнала доступа на тройку (наблюдатель, пациент, раздел) —
// не абсолютная гарантия. Список разделов синхронизировать с
// accessSectionValidator в convex/tables/accessLogs.ts (проверяет
// doctorData.check.mjs).
export const ACCESS_SECTIONS = [
  "meals",
  "glucose",
  "bloodPressure",
  "steps",
  "weight",
  "history",
  "notes",
] as const;

export type AccessSection = (typeof ACCESS_SECTIONS)[number];

export const ACCESS_LOG_THROTTLE_MS = 15 * 60_000;

export function shouldLogAccess(
  lastAccessedAt: number | undefined,
  now: number
): boolean {
  return (
    lastAccessedAt === undefined ||
    now - lastAccessedAt >= ACCESS_LOG_THROTTLE_MS
  );
}
