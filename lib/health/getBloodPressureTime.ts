// Чистый модуль без зависимостей от convex/react/react-native — импортируется
// и клиентом, и Convex, и ts-node verify-скриптами.
//
// Fallback на `_creationTime` остаётся постоянно (защита от строк до
// бэкфилла, фаза 79, D-05). Параметр recordedAt намеренно optional, чтобы
// после шага 2 схемы не ловить no-unnecessary-condition.
export function getBloodPressureTime(reading: {
  _creationTime: number;
  recordedAt?: number;
}): number {
  return reading.recordedAt ?? reading._creationTime;
}
