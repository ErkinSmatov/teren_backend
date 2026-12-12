// Чистый модуль без convex/server, _generated и react-native.
//
// D-10: агрегат дня. Источники уже отфильтрованы по дню вызывающим
// (recalcDay); блюда со status error/deleted функция исключает сама — как
// прежний getPatientHistory. Необязательные поля добавляются условно, чтобы в
// объекте не было ключей со значением undefined (Convex их не принимает).
import { getBloodPressureTime } from "@/lib/health/getBloodPressureTime";

export type DayAggregateValues = {
  mealsCount: number;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  glucose?: {
    unit: "mmol/L" | "mg/dL";
    average: number;
    min: number;
    max: number;
    count: number;
  };
  bloodPressure?: {
    count: number;
    avgSystolic: number;
    avgDiastolic: number;
    avgPulse?: number;
    lastSystolic: number;
    lastDiastolic: number;
    lastPulse?: number;
    lastRecordedAt: number;
  };
  steps?: number;
  activeEnergyKcal?: number;
  distanceMeters?: number;
  weight?: number;
};

export type DayAggregateSources = {
  meals: {
    status: "pending" | "processing" | "done" | "error" | "deleted";
    totalMacros?: {
      calories: number;
      protein: number;
      fat: number;
      carbs: number;
    };
  }[];
  glucose: {
    value: number;
    unit: "mmol/L" | "mg/dL";
    recordedAt: number;
  }[];
  bloodPressure: {
    systolic: number;
    diastolic: number;
    pulse?: number;
    recordedAt?: number;
    _creationTime: number;
  }[];
  movement: {
    steps: number;
    activeEnergyKcal: number;
    distanceMeters: number;
  } | null;
  weights: { weight: number; recordedAt: number }[];
};

const round1 = (value: number) => Math.round(value * 10) / 10;
const sum = (values: number[]) => values.reduce((acc, value) => acc + value, 0);

function computeGlucose(
  readings: DayAggregateSources["glucose"]
): DayAggregateValues["glucose"] {
  if (readings.length === 0) return undefined;
  const sorted = [...readings].sort((a, b) => b.recordedAt - a.recordedAt);
  const unit = sorted[0].unit;
  const values = sorted
    .filter((reading) => reading.unit === unit)
    .map((reading) => reading.value);
  return {
    unit,
    average: round1(sum(values) / values.length),
    min: Math.min(...values),
    max: Math.max(...values),
    count: values.length,
  };
}

function computeBloodPressure(
  readings: DayAggregateSources["bloodPressure"]
): DayAggregateValues["bloodPressure"] {
  if (readings.length === 0) return undefined;
  const sorted = [...readings].sort(
    (a, b) => getBloodPressureTime(b) - getBloodPressureTime(a)
  );
  const last = sorted[0];
  const pulses = readings.flatMap((reading) =>
    reading.pulse === undefined ? [] : [reading.pulse]
  );
  return {
    count: readings.length,
    avgSystolic: Math.round(sum(readings.map((r) => r.systolic)) / readings.length),
    avgDiastolic: Math.round(
      sum(readings.map((r) => r.diastolic)) / readings.length
    ),
    ...(pulses.length > 0
      ? { avgPulse: Math.round(sum(pulses) / pulses.length) }
      : {}),
    lastSystolic: last.systolic,
    lastDiastolic: last.diastolic,
    ...(last.pulse !== undefined ? { lastPulse: last.pulse } : {}),
    lastRecordedAt: getBloodPressureTime(last),
  };
}

export function computeDayAggregate(
  sources: DayAggregateSources
): DayAggregateValues | null {
  const meals = sources.meals.filter(
    (meal) => meal.status !== "error" && meal.status !== "deleted"
  );
  const { movement, weights } = sources;

  if (
    meals.length === 0 &&
    sources.glucose.length === 0 &&
    sources.bloodPressure.length === 0 &&
    movement === null &&
    weights.length === 0
  ) {
    return null;
  }

  const macroSum = (key: "calories" | "protein" | "fat" | "carbs") =>
    sum(meals.map((meal) => meal.totalMacros?.[key] ?? 0));

  const glucose = computeGlucose(sources.glucose);
  const bloodPressure = computeBloodPressure(sources.bloodPressure);
  const latestWeight = [...weights].sort(
    (a, b) => b.recordedAt - a.recordedAt
  )[0] as { weight: number; recordedAt: number } | undefined;

  return {
    mealsCount: meals.length,
    calories: Math.round(macroSum("calories")),
    protein: round1(macroSum("protein")),
    carbs: round1(macroSum("carbs")),
    fat: round1(macroSum("fat")),
    ...(glucose ? { glucose } : {}),
    ...(bloodPressure ? { bloodPressure } : {}),
    ...(movement
      ? {
          steps: movement.steps,
          activeEnergyKcal: movement.activeEnergyKcal,
          distanceMeters: movement.distanceMeters,
        }
      : {}),
    ...(latestWeight ? { weight: latestWeight.weight } : {}),
  };
}
