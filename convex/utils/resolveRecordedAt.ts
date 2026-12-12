// Чистый модуль без convex/server: импортируется Convex и ts-node
// verify-скриптами.
//
// Фаза 79, D-04: время измерения давления не может быть в будущем (допуск на
// рассинхрон часов клиента — MAX_CLOCK_SKEW_MS) и не раньше 2000 года.
// Глубину в прошлое иначе не ограничиваем.
import { MAX_CLOCK_SKEW_MS } from "./resolveEatenAt";

export const MIN_RECORDED_AT_MS = Date.UTC(2000, 0, 1);

export function resolveRecordedAt(
  requested: number | undefined,
  now: number
): number {
  if (requested === undefined) return now;
  if (
    !Number.isFinite(requested) ||
    requested < MIN_RECORDED_AT_MS ||
    requested > now + MAX_CLOCK_SKEW_MS
  ) {
    throw new Error("Invalid recordedAt");
  }
  return requested;
}
