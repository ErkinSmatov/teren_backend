// Чистый модуль без зависимостей от convex/react-native.
//
// D-01: запись истории веса делает сервер внутри updateProfile/
// completeOnboarding, чтобы старые версии приложения тоже попадали в историю.

// Санитарные границы сервера шире пикера 30..300, чтобы не ломать
// существующие профили.
export const WEIGHT_MIN_KG = 20;
export const WEIGHT_MAX_KG = 400;

export function isWeightValid(kg: number): boolean {
  return Number.isFinite(kg) && kg >= WEIGHT_MIN_KG && kg <= WEIGHT_MAX_KG;
}

export function shouldRecordWeight({
  previous,
  next,
  hasWeightUpdatedAt,
}: {
  previous: number | undefined;
  next: number | undefined;
  hasWeightUpdatedAt: boolean;
}): boolean {
  return next !== undefined && (previous !== next || hasWeightUpdatedAt);
}
