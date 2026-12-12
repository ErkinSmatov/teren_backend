/** Калории из БЖУ по коэффициентам Этуотера: 4 / 9 / 4 ккал на грамм. */
export default function macrosToKcal(macros: {
  protein?: number;
  fat?: number;
  carbs?: number;
}): number {
  "worklet";
  const { protein = 0, fat = 0, carbs = 0 } = macros;
  return 4 * (protein + carbs) + 9 * fat;
}
