import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { anyApi } from "convex/server";
import type { Id } from "../../_generated/dataModel";
import { makeTest } from "../../test.setup";
import {
  asSession,
  seedDoctorAccount,
  seedPatientData,
  seedPatientLink,
} from "../../test.fixtures";

const api = anyApi.doctor.patients;
type T = ReturnType<typeof makeTest>;
type Any = Record<string, unknown>;
type Sess = ReturnType<typeof asSession>;

const NOW = Date.UTC(2026, 5, 10, 12, 0, 0);
const MIN = 60 * 1000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

async function setup() {
  const t = makeTest();
  const d = await seedDoctorAccount(t, { email: "d@x.kz", twoFactor: "valid", withClinic: true });
  return { t, d, as: asSession(t, d.userId, d.sessionId) };
}
const get = async (as: Sess, patientId: Id<"users">, periodDays = 7, mealDays = 7): Promise<Any> =>
  (await as.mutation(api.get.default as never, { patientId, periodDays, mealDays } as never)) as unknown as Any;
function clinicOf(d: { clinicId?: Id<"clinics"> }): Id<"clinics"> {
  if (!d.clinicId) throw new Error("no clinic");
  return d.clinicId;
}
const logs = (t: T) => t.run(async (ctx) => ctx.db.query("accessLogs").collect());

describe("doctor/patients/get", () => {
  test("активная связь: профиль, ряды, блюда done и заметки", async () => {
    const { t, d, as } = await setup();
    const { patientId } = await seedPatientLink(t, d.userId, "active");
    await seedPatientData(t, patientId, { name: "Айгерим" });
    await t.run(async (ctx) => {
      await ctx.db.insert("doctorNotes", {
        patientId,
        authorUserId: d.userId,
        clinicId: clinicOf(d),
        text: "заметка",
        createdAt: NOW,
      });
    });
    const r = await get(as, patientId, 7, 7);
    expect(r.ok).toBe(true);
    expect((r.patient as Any).displayName).toBe("Айгерим");
    expect((r.profile as Any).stepsGoal).toBe(8000);
    expect(r.profile).not.toHaveProperty("name");
    expect((r.series as Any).periodDays).toBe(7);
    const days = (r.meals as { days: { meals: { name: string }[] }[] }).days;
    const names = days.flatMap((x) => x.meals.map((m) => m.name));
    expect(names).toEqual(["Тестовое блюдо"]);
    expect((r.notes as { text: string }[]).map((n) => n.text)).toEqual(["заметка"]);
  });

  test("periodDays 30 даёт daily", async () => {
    const { t, d, as } = await setup();
    const { patientId } = await seedPatientLink(t, d.userId, "active");
    await seedPatientData(t, patientId);
    const r = await get(as, patientId, 30);
    expect((r.series as Any).granularity).toBe("daily");
  });

  test("чужой, pending и revoked дают no_active_link без данных", async () => {
    const { t, d, as } = await setup();
    const other = await seedDoctorAccount(t, { email: "o@x.kz" });
    const foreign = (await seedPatientLink(t, other.userId, "active")).patientId;
    const pending = (await seedPatientLink(t, d.userId, "pending")).patientId;
    const revoked = (await seedPatientLink(t, d.userId, "revoked")).patientId;
    for (const id of [foreign, pending, revoked]) {
      await seedPatientData(t, id);
      expect(await get(as, id)).toEqual({ ok: false, code: "no_active_link" });
    }
    const all = await logs(t);
    expect(all.filter((l) => l.outcome === "denied")).toHaveLength(3);
    expect(all.filter((l) => l.outcome === "granted")).toHaveLength(0);
  });

  test("дедуп granted: 5 вызовов дают 7 записей, через 15 минут ещё 7", async () => {
    const { t, d, as } = await setup();
    const { patientId } = await seedPatientLink(t, d.userId, "active");
    for (let i = 0; i < 5; i++) await get(as, patientId);
    const granted = async () => (await logs(t)).filter((l) => l.outcome === "granted");
    expect(await granted()).toHaveLength(7);
    vi.setSystemTime(NOW + 16 * MIN);
    await get(as, patientId);
    expect(await granted()).toHaveLength(14);
  });

  test("отзыв связи между вызовами скрывает карточку", async () => {
    const { t, d, as } = await setup();
    const { patientId } = await seedPatientLink(t, d.userId, "active");
    expect((await get(as, patientId)).ok).toBe(true);
    await t.run(async (ctx) => {
      const link = await ctx.db
        .query("observerLinks")
        .withIndex("byObserverId", (q) => q.eq("observerId", d.userId))
        .first();
      if (link) await ctx.db.patch(link._id, { status: "revoked" });
    });
    expect(await get(as, patientId)).toEqual({ ok: false, code: "no_active_link" });
  });

  test("врач другой клиники не видит заметок первой клиники", async () => {
    const { t, d } = await setup();
    const { patientId } = await seedPatientLink(t, d.userId, "active");
    const second = await seedDoctorAccount(t, {
      email: "s@x.kz",
      twoFactor: "valid",
      withClinic: true,
    });
    await t.run(async (ctx) => {
      await ctx.db.insert("observerLinks", {
        observerId: second.userId,
        patientId,
        status: "active",
        requestedAt: NOW,
        confirmedAt: NOW,
      });
      await ctx.db.insert("doctorNotes", {
        patientId,
        authorUserId: d.userId,
        clinicId: clinicOf(d),
        text: "секрет клиники",
        createdAt: NOW,
      });
    });
    const r = await get(asSession(t, second.userId, second.sessionId), patientId);
    expect(r.ok).toBe(true);
    expect(r.notes).toEqual([]);
  });
});
