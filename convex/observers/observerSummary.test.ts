// Тесты имени врача и пометки в сводке наблюдателя + выбор push OBS-01/OBS-02
// (Фаза 81, план 04).
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Id } from "../_generated/dataModel";
import { makeTest } from "../test.setup";
import {
  seedAppUser,
  seedDoctorAccount,
  seedPhonePatient,
} from "../test.fixtures";
import { resolveObserverSummary } from "./utils/observerSummary";
import { requestObservation } from "./utils/requestObservation";

type T = ReturnType<typeof makeTest>;

const NOW = Date.UTC(2026, 5, 10, 12, 0, 0);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

function summary(t: T, observerId: Id<"users">) {
  return t.run(async (ctx) => resolveObserverSummary(ctx, observerId));
}

async function scheduledPushTitles(t: T) {
  return await t.run(async (ctx) => {
    const rows = await ctx.db.system.query("_scheduled_functions").collect();
    return rows
      .filter((r) => r.name.includes("sendPushNotification"))
      .flatMap(
        (r) => (r.args[0] as { messages: { title: string }[] }).messages
      )
      .map((m) => m.title);
  });
}

describe("resolveObserverSummary: врач без имени в users", () => {
  test("verified web-врач: ФИО и клиника вместо «Гость»", async () => {
    const t = makeTest();
    const doc = await seedDoctorAccount(t, { email: "d@x.kz" });
    expect(await summary(t, doc.userId)).toEqual({
      displayName: "Test Doctor",
      doctor: { clinic: "Test Clinic" },
    });
  });

  test("pending-врач: «Гость», без пометки", async () => {
    const t = makeTest();
    const doc = await seedDoctorAccount(t, {
      email: "p@x.kz",
      doctorStatus: "pending",
    });
    expect(await summary(t, doc.userId)).toEqual({
      displayName: "Гость",
      doctor: null,
    });
  });

  test("наблюдатель с users.name: имя из users", async () => {
    const t = makeTest();
    const user = await seedAppUser(t);
    await t.run(async (ctx) => ctx.db.patch(user.userId, { name: "Анна" }));
    expect(await summary(t, user.userId)).toEqual({
      displayName: "Анна",
      doctor: null,
    });
  });
});

describe("notifyPatient: OBS-01 / OBS-02", () => {
  async function setup() {
    const t = makeTest();
    const patient = await seedPhonePatient(t, "+77011234567", {
      verified: true,
      pushToken: true,
    });
    return { t, patient };
  }

  test("verified-врач: «Врач предлагает наблюдать»", async () => {
    const { t, patient } = await setup();
    const doc = await seedDoctorAccount(t, { email: "d@x.kz" });
    await t.run(async (ctx) =>
      requestObservation(ctx, {
        observerId: doc.userId,
        patientId: patient.userId,
        now: NOW,
      })
    );
    expect(await scheduledPushTitles(t)).toEqual(["Врач предлагает наблюдать"]);
  });

  test("обычный наблюдатель: прежний «Запрос на наблюдение»", async () => {
    const { t, patient } = await setup();
    const observer = await seedAppUser(t);
    await t.run(async (ctx) =>
      requestObservation(ctx, {
        observerId: observer.userId,
        patientId: patient.userId,
        now: NOW,
      })
    );
    expect(await scheduledPushTitles(t)).toEqual(["Запрос на наблюдение"]);
  });
});
