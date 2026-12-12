/** Вектор единичной длины; нулевой или битый вектор возвращается как есть. */
export default function l2Normalize(vector: number[]): number[] {
  const length = Math.hypot(...vector);
  return length > 0 && Number.isFinite(length)
    ? vector.map((x) => x / length)
    : vector;
}
