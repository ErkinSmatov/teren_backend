import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { anyApi } from "convex/server";
import { makeTest } from "../../test.setup";
import {
  asSession,
  seedDoctorAccount,
  seedPatientData,
  seedPatientLink,
} from "../../test.fixtures";

// D-04: фото, id хранилища и ингредиенты не попадают ни в ответы, ни в журналы.
const api = anyApi.doctor.patients;
type Any = Record<string, unknown>;
const NOW = Date.UTC(2026, 5, 10, 12, 0, 0);
const NOTE_TEXT = "уникальная-заметка-врача";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

function expectClean(label: string, value: unknown, needles: string[]) {
  const s = JSON.stringify(value);
  for (const n of needles) {
    expect(s.includes(n), `${label} содержит ${n}`).toBe(false);
  }
}

describe("D-04: фото не утекают", () => {
  test("ответы list/get и журналы чисты", async () => {
    const t = makeTest();
    const d = await seedDoctorAccount(t, { email: "d@x.kz", twoFactor: "valid", withClinic: true });
    const as = asSession(t, d.userId, d.sessionId);
    const { patientId } = await seedPatientLink(t, d.userId, "active");
    const seeded = await seedPatientData(t, patientId, { name: "Айгерим" });
    await t.run(async (ctx) => {
      if (!d.clinicId) throw new Error("no clinic");
      await ctx.db.insert("doctorNotes", {
        patientId,
        authorUserId: d.userId,
        clinicId: d.clinicId,
        text: NOTE_TEXT,
        createdAt: NOW,
      });
    });

    const responseNeedles = [
      String(seeded.photoStorageId),
      String(seeded.mealItemId),
      "photoStorageId",
      "storage",
      "mealItems",
      "confirmedItems",
      "рис",
    ];
    const run = async (label: string, ref: unknown, args: Any) => {
      const r = await as.mutation(ref as never, args as never);
      expectClean(label, r, responseNeedles);
    };
    for (const periodDays of [7, 30, 90]) {
      for (const mealDays of [7, 14]) {
        await run(`get ${periodDays}/${mealDays}`, api.get.default, {
          patientId,
          periodDays,
          mealDays,
        });
      }
    }
    await run("list", api.list.default, {});

    // Строка списка (82-15): только явный набор полей, включая прогресс за сегодня.
    const listed = (await as.mutation(api.list.default as never, {} as never)) as unknown as {
      rows: Record<string, unknown>[];
    };
    expect(Object.keys(listed.rows[0]).sort()).toEqual(
      [
        "approximate",
        "caloriesEaten",
        "caloriesGoal",
        "displayName",
        "lastBloodPressure",
        "lastGlucose",
        "macroGoals",
        "macros",
        "patientId",
        "status",
        "steps",
        "stepsGoal",
      ].sort()
    );

    const logNeedles = [...responseNeedles, NOTE_TEXT, "\"value\"", "systolic"];
    const audit = await t.run(async (ctx) => ctx.db.query("auditEvents").collect());
    const access = await t.run(async (ctx) => ctx.db.query("accessLogs").collect());
    expect(audit.length).toBeGreaterThan(0);
    expect(access.length).toBeGreaterThan(0);
    expectClean("auditEvents", audit, logNeedles);
    expectClean("accessLogs", access, logNeedles);
  });
});
