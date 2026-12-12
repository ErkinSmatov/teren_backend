import { describe, expect, test } from "vitest";
import {
  BP_NORMAL,
  DAY_MS,
  EVAL_WINDOW_MS,
  GLUCOSE_NORMAL_MMOL,
  NO_DATA_DAYS,
  classifyBloodPressure,
  classifyGlucose,
  computePatientStatus,
  toMmol,
  worstLevel,
  type BpSample,
  type GlucoseSample,
} from "./trafficLight";

const NOW = 1_800_000_000_000;
const H = 3_600_000;

const glu = (value: number, agoMs: number, unit: GlucoseSample["unit"] = "mmol/L"): GlucoseSample => ({
  value,
  unit,
  recordedAt: NOW - agoMs,
});
const bp = (systolic: number, diastolic: number, agoMs: number): BpSample => ({
  systolic,
  diastolic,
  recordedAt: NOW - agoMs,
});

describe("константы", () => {
  test("N дней и окно оценки", () => {
    expect(NO_DATA_DAYS).toBe(3);
    expect(EVAL_WINDOW_MS).toBe(24 * H);
    expect(DAY_MS).toBe(24 * H);
  });

  test("нормальные зоны выведены из строки «в норме»", () => {
    expect(GLUCOSE_NORMAL_MMOL).toEqual({ min: 3.9, max: 10.0 });
    expect(BP_NORMAL.systolic).toEqual({ min: 100, max: 139 });
    expect(BP_NORMAL.diastolic).toEqual({ min: 60, max: 89 });
  });

  test("пересчёт мг/дл делением на 18", () => {
    expect(toMmol(180, "mg/dL")).toBe(10);
    expect(toMmol(5.5, "mmol/L")).toBe(5.5);
  });
});

describe("classifyGlucose, ммоль/л", () => {
  test.each([
    [2.9, "critical"],
    [2.99, "critical"],
    [3.0, "warning"],
    [3.85, "warning"],
    [3.89, "warning"],
    [3.9, "ok"],
    [9.95, "ok"],
    [9.99, "ok"],
    [10.0, "warning"],
    [13.8, "warning"],
    [13.89, "warning"],
    [13.9, "critical"],
    [20, "critical"],
  ] as const)("%f -> %s", (v, level) => {
    expect(classifyGlucose(v, "mmol/L")).toBe(level);
  });
});

describe("classifyGlucose, мг/дл (делится на 18)", () => {
  test.each([
    [53, "critical"],
    [54, "warning"],
    [69, "warning"],
    [71, "ok"],
    [179, "ok"],
    [180, "warning"],
    [250, "warning"],
    [251, "critical"],
  ] as const)("%f -> %s", (v, level) => {
    expect(classifyGlucose(v, "mg/dL")).toBe(level);
  });

  test("70 мг/дл = 3,888 ммоль/л < 3,9, поэтому «внимание» (следствие утверждённого множителя 18)", () => {
    expect(classifyGlucose(70, "mg/dL")).toBe("warning");
  });
});

describe("classifyBloodPressure", () => {
  test.each([
    [120, 80, "ok"],
    [100, 60, "ok"],
    [139, 89, "ok"],
    [140, 80, "warning"],
    [179, 89, "warning"],
    [180, 80, "critical"],
    [99, 70, "warning"],
    [90, 70, "warning"],
    [89, 70, "critical"],
    [120, 90, "warning"],
    [120, 119, "warning"],
    [120, 120, "critical"],
    [120, 59, "critical"],
    [105, 55, "critical"],
    [150, 125, "critical"],
  ] as const)("%i/%i -> %s", (s, d, level) => {
    expect(classifyBloodPressure(s, d)).toBe(level);
  });
});

describe("worstLevel", () => {
  test("порядок ok < warning < critical", () => {
    expect(worstLevel("ok", "warning")).toBe("warning");
    expect(worstLevel("critical", "warning")).toBe("critical");
    expect(worstLevel("ok", "ok")).toBe("ok");
  });
});

describe("computePatientStatus", () => {
  test("нет записей вообще -> no_data, 3 дня", () => {
    const r = computePatientStatus({ now: NOW, lastRecordAt: undefined, glucose: [], bloodPressure: [] });
    expect(r.status).toBe("no_data");
    expect(r.reason).toEqual({ code: "no_data", days: 3 });
    expect(r.lastRecordAt).toBeNull();
  });

  test("запись ровно 3 суток назад -> no_data, days 3", () => {
    const r = computePatientStatus({ now: NOW, lastRecordAt: NOW - 3 * DAY_MS, glucose: [], bloodPressure: [] });
    expect(r.status).toBe("no_data");
    expect(r.reason).toEqual({ code: "no_data", days: 3 });
  });

  test("запись 5,5 суток назад -> days 5", () => {
    const r = computePatientStatus({ now: NOW, lastRecordAt: NOW - 5.5 * DAY_MS, glucose: [], bloodPressure: [] });
    expect(r.reason).toEqual({ code: "no_data", days: 5 });
    expect(r.lastRecordAt).toBe(NOW - 5.5 * DAY_MS);
  });

  test("чуть меньше 3 суток -> не no_data", () => {
    const r = computePatientStatus({ now: NOW, lastRecordAt: NOW - 3 * DAY_MS + 1, glucose: [], bloodPressure: [] });
    expect(r.status).toBe("ok");
    expect(r.reason).toEqual({ code: "nothing_to_evaluate" });
  });

  test("no_data перекрывает давнее критичное значение (D-08)", () => {
    const r = computePatientStatus({
      now: NOW,
      lastRecordAt: NOW - 4 * DAY_MS,
      glucose: [glu(2.0, 4 * DAY_MS)],
      bloodPressure: [],
    });
    expect(r.status).toBe("no_data");
  });

  test("значение старше 24 ч не учитывается", () => {
    const r = computePatientStatus({
      now: NOW,
      lastRecordAt: NOW - 25 * H,
      glucose: [glu(2.0, 25 * H)],
      bloodPressure: [],
    });
    expect(r.status).toBe("ok");
    expect(r.reason).toEqual({ code: "nothing_to_evaluate" });
  });

  test("ровно 24 ч назад не учитывается, 24 ч минус 1 мс учитывается", () => {
    const out = computePatientStatus({ now: NOW, lastRecordAt: NOW - 24 * H, glucose: [glu(2.0, 24 * H)], bloodPressure: [] });
    expect(out.status).toBe("ok");
    const inn = computePatientStatus({ now: NOW, lastRecordAt: NOW - 24 * H + 1, glucose: [glu(2.0, 24 * H - 1)], bloodPressure: [] });
    expect(inn.status).toBe("critical");
  });

  test("значение из будущего не учитывается", () => {
    const r = computePatientStatus({
      now: NOW,
      lastRecordAt: NOW,
      glucose: [{ value: 2.0, unit: "mmol/L", recordedAt: NOW + 1 }],
      bloodPressure: [],
    });
    expect(r.status).toBe("ok");
  });

  test("всё в норме -> ok / in_range", () => {
    const r = computePatientStatus({
      now: NOW,
      lastRecordAt: NOW - H,
      glucose: [glu(5.5, 2 * H)],
      bloodPressure: [bp(120, 80, H)],
    });
    expect(r.status).toBe("ok");
    expect(r.reason).toEqual({ code: "in_range" });
    expect(r.lastRecordAt).toBe(NOW - H);
  });

  test("критичная глюкоза при нормальном давлении -> critical, причина glucose", () => {
    const sample = glu(2.5, 3 * H);
    const r = computePatientStatus({
      now: NOW,
      lastRecordAt: NOW - H,
      glucose: [glu(5.5, 5 * H), sample],
      bloodPressure: [bp(120, 80, H)],
    });
    expect(r.status).toBe("critical");
    expect(r.reason).toEqual({ code: "glucose", level: "critical", sample });
  });

  test("критичное давление при нормальной глюкозе -> причина blood_pressure", () => {
    const sample = bp(185, 100, 2 * H);
    const r = computePatientStatus({
      now: NOW,
      lastRecordAt: NOW - H,
      glucose: [glu(5.5, H)],
      bloodPressure: [sample],
    });
    expect(r.status).toBe("critical");
    expect(r.reason).toEqual({ code: "blood_pressure", level: "critical", sample });
  });

  test("глюкоза в мг/дл участвует в статусе", () => {
    const r = computePatientStatus({ now: NOW, lastRecordAt: NOW - H, glucose: [glu(260, H, "mg/dL")], bloodPressure: [] });
    expect(r.status).toBe("critical");
  });

  test("внимание хуже нормы, критично хуже внимания", () => {
    const r = computePatientStatus({
      now: NOW,
      lastRecordAt: NOW - H,
      glucose: [glu(11, 2 * H)],
      bloodPressure: [bp(190, 100, 3 * H)],
    });
    expect(r.status).toBe("critical");
    expect(r.reason.code).toBe("blood_pressure");
  });

  test("при равных уровнях в одном типе причина — самый свежий замер", () => {
    const older = glu(2.0, 10 * H);
    const newer = glu(2.5, 2 * H);
    const r = computePatientStatus({ now: NOW, lastRecordAt: NOW - 2 * H, glucose: [older, newer], bloodPressure: [] });
    expect(r.reason).toEqual({ code: "glucose", level: "critical", sample: newer });
  });

  test("более тяжёлый старый замер важнее свежего менее тяжёлого", () => {
    const heavy = glu(2.0, 10 * H);
    const light = glu(11, 1 * H);
    const r = computePatientStatus({ now: NOW, lastRecordAt: NOW - H, glucose: [light, heavy], bloodPressure: [] });
    expect(r.status).toBe("critical");
    expect(r.reason).toEqual({ code: "glucose", level: "critical", sample: heavy });
  });

  test("равные уровни глюкозы и давления: побеждает более свежий замер", () => {
    const g = glu(2.0, 5 * H);
    const p = bp(190, 100, 1 * H);
    const r = computePatientStatus({ now: NOW, lastRecordAt: NOW - H, glucose: [g], bloodPressure: [p] });
    expect(r.reason).toEqual({ code: "blood_pressure", level: "critical", sample: p });

    const g2 = glu(2.0, 1 * H);
    const p2 = bp(190, 100, 5 * H);
    const r2 = computePatientStatus({ now: NOW, lastRecordAt: NOW - H, glucose: [g2], bloodPressure: [p2] });
    expect(r2.reason).toEqual({ code: "glucose", level: "critical", sample: g2 });
  });

  test("равные уровни и равное время: причина — глюкоза (давление только если свежее)", () => {
    const g = glu(2.0, 2 * H);
    const p = bp(190, 100, 2 * H);
    const r = computePatientStatus({ now: NOW, lastRecordAt: NOW - 2 * H, glucose: [g], bloodPressure: [p] });
    expect(r.reason.code).toBe("glucose");
  });

  test("lastRecordAt возвращается как есть", () => {
    const r = computePatientStatus({ now: NOW, lastRecordAt: NOW - 10 * H, glucose: [], bloodPressure: [] });
    expect(r.lastRecordAt).toBe(NOW - 10 * H);
  });
});
