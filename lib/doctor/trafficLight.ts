// Чистый модуль без зависимостей от convex/react.
// Пороги утверждены пользователем 2026-11-27 (D-06), общий модуль для фазы 83.
//
// Утверждённые правила:
// - интервалы полуоткрытые, граница принадлежит более тяжёлому статусу, зазоров нет;
// - каноническая единица глюкозы ммоль/л, мг/дл пересчитывается делением на 18;
// - давление: худшее из систолического и диастолического;
// - окно оценки 24 ч, худший статус побеждает (D-08);
// - нет записей NO_DATA_DAYS суток = no_data и перекрывает давнее критичное (D-07).

export type Level = "ok" | "warning" | "critical";
export type HealthStatus = Level | "no_data";
export type GlucoseUnit = "mmol/L" | "mg/dL";
export type GlucoseSample = { value: number; unit: GlucoseUnit; recordedAt: number };
export type BpSample = { systolic: number; diastolic: number; recordedAt: number };

export const DAY_MS = 24 * 60 * 60 * 1000;
export const NO_DATA_DAYS = 3;
export const EVAL_WINDOW_MS = DAY_MS;

// --- Глюкоза, ммоль/л ---
export const GLUCOSE_MGDL_PER_MMOL = 18;
// критично: < 3.0 или >= 13.9
const GLUCOSE_CRITICAL_LOW = 3.0;
const GLUCOSE_CRITICAL_HIGH = 13.9;
// внимание: [3.0, 3.9) и [10.0, 13.9); норма: [3.9, 10.0)
const GLUCOSE_NORMAL_LOW = 3.9;
const GLUCOSE_NORMAL_HIGH = 10.0;

// Нормальная зона графика: от min включительно до max исключительно.
export const GLUCOSE_NORMAL_MMOL = {
  min: GLUCOSE_NORMAL_LOW,
  max: GLUCOSE_NORMAL_HIGH,
} as const;

// --- Давление, мм рт. ст. ---
const SBP_CRITICAL_LOW = 90; // < 90 критично
const SBP_CRITICAL_HIGH = 180; // >= 180 критично
const SBP_NORMAL_LOW = 100; // 90-99 внимание
const SBP_NORMAL_HIGH = 139; // 140-179 внимание
const DBP_CRITICAL_LOW = 60; // < 60 критично
const DBP_CRITICAL_HIGH = 120; // >= 120 критично
const DBP_NORMAL_HIGH = 89; // 90-119 внимание

// Нормальная зона графика, границы включительные.
export const BP_NORMAL = {
  systolic: { min: SBP_NORMAL_LOW, max: SBP_NORMAL_HIGH },
  diastolic: { min: DBP_CRITICAL_LOW, max: DBP_NORMAL_HIGH },
} as const;

export function toMmol(value: number, unit: GlucoseUnit): number {
  return unit === "mg/dL" ? value / GLUCOSE_MGDL_PER_MMOL : value;
}

export function classifyGlucose(value: number, unit: GlucoseUnit): Level {
  const v = toMmol(value, unit);
  if (v < GLUCOSE_CRITICAL_LOW || v >= GLUCOSE_CRITICAL_HIGH) return "critical";
  if (v < GLUCOSE_NORMAL_LOW || v >= GLUCOSE_NORMAL_HIGH) return "warning";
  return "ok";
}

export function classifyBloodPressure(systolic: number, diastolic: number): Level {
  if (
    systolic < SBP_CRITICAL_LOW ||
    systolic >= SBP_CRITICAL_HIGH ||
    diastolic < DBP_CRITICAL_LOW ||
    diastolic >= DBP_CRITICAL_HIGH
  ) {
    return "critical";
  }
  if (
    systolic < SBP_NORMAL_LOW ||
    systolic > SBP_NORMAL_HIGH ||
    diastolic > DBP_NORMAL_HIGH
  ) {
    return "warning";
  }
  return "ok";
}

const RANK: Record<Level, number> = { ok: 0, warning: 1, critical: 2 };

export function worstLevel(a: Level, b: Level): Level {
  return RANK[b] > RANK[a] ? b : a;
}

export type StatusReason =
  | { code: "no_data"; days: number }
  | { code: "nothing_to_evaluate" }
  | { code: "in_range" }
  | { code: "glucose"; level: Level; sample: GlucoseSample }
  | { code: "blood_pressure"; level: Level; sample: BpSample };

export type PatientStatus = {
  status: HealthStatus;
  reason: StatusReason;
  lastRecordAt: number | null;
};

/** Самый тяжёлый замер, при равенстве уровней самый свежий. */
function pickWorst<T extends { recordedAt: number }>(
  items: T[],
  levelOf: (item: T) => Level
): { level: Level; sample: T } | null {
  let best: { level: Level; sample: T } | null = null;
  for (const sample of items) {
    const level = levelOf(sample);
    if (
      best === null ||
      RANK[level] > RANK[best.level] ||
      (level === best.level && sample.recordedAt > best.sample.recordedAt)
    ) {
      best = { level, sample };
    }
  }
  return best;
}

export function computePatientStatus(input: {
  now: number;
  /**
   * Время последней записи пациента. Вызывающий код (82-07) считает записью
   * глюкозу, давление, вес, приём пищи и строку шагов только при шагах > 0
   * (иначе синхронизация часов с нулём шагов маскирует отсутствие данных).
   */
  lastRecordAt: number | undefined;
  glucose: GlucoseSample[];
  bloodPressure: BpSample[];
}): PatientStatus {
  const { now, lastRecordAt } = input;

  if (lastRecordAt === undefined) {
    return {
      status: "no_data",
      reason: { code: "no_data", days: NO_DATA_DAYS },
      lastRecordAt: null,
    };
  }
  const sinceLast = now - lastRecordAt;
  if (sinceLast >= NO_DATA_DAYS * DAY_MS) {
    return {
      status: "no_data",
      reason: { code: "no_data", days: Math.floor(sinceLast / DAY_MS) },
      lastRecordAt,
    };
  }

  // Окно (now - 24 ч, now]
  const from = now - EVAL_WINDOW_MS;
  const inWindow = (t: number) => t > from && t <= now;
  const glucose = input.glucose.filter((s) => inWindow(s.recordedAt));
  const bloodPressure = input.bloodPressure.filter((s) => inWindow(s.recordedAt));

  if (glucose.length === 0 && bloodPressure.length === 0) {
    return { status: "ok", reason: { code: "nothing_to_evaluate" }, lastRecordAt };
  }

  const g = pickWorst(glucose, (s) => classifyGlucose(s.value, s.unit));
  const p = pickWorst(bloodPressure, (s) => classifyBloodPressure(s.systolic, s.diastolic));

  const status: Level = worstLevel(g?.level ?? "ok", p?.level ?? "ok");
  if (status === "ok") {
    return { status: "ok", reason: { code: "in_range" }, lastRecordAt };
  }

  const gMatches = g !== null && g.level === status;
  const pMatches = p !== null && p.level === status;
  // Давление выбирается, только если оно строго свежее глюкозы (или глюкоза не подходит).
  const usePressure =
    pMatches && (!gMatches || p.sample.recordedAt > g.sample.recordedAt);

  if (usePressure) {
    return {
      status,
      reason: { code: "blood_pressure", level: status, sample: p.sample },
      lastRecordAt,
    };
  }
  if (g !== null) {
    return {
      status,
      reason: { code: "glucose", level: status, sample: g.sample },
      lastRecordAt,
    };
  }
  // Недостижимо: status != ok означает, что подходит глюкоза или давление.
  return { status: "ok", reason: { code: "in_range" }, lastRecordAt };
}
