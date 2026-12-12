// Тесты общего ядра requestObservation (Фаза 81, план 03).
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Id } from "../_generated/dataModel";
import { makeTest } from "../test.setup";
import { seedAppUser, seedPhonePatient } from "../test.fixtures";
import { DECLINE_COOLDOWN_MS } from "@/lib/observers/linkStatus";
import {
  MAX_PENDING_PER_PATIENT,
  requestObservation,
} from "./utils/requestObservation";

type T = ReturnType<typeof makeTest>;

const NOW = Date.UTC(2026, 5, 10, 12, 0, 0);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

async function setup() {
  const t = makeTest();
  const patient = await seedPhonePatient(t, "+77011234567", {
    verified: true,
    pushToken: true,
  });
  const observer = await seedAppUser(t);
  return { t, patient, observer };
}

function call(t: T, observerId: Id<"users">, patientId: Id<"users">, now = NOW) {
  return t.run(async (ctx) => requestObservation(ctx, { observerId, patientId, now }));
}

async function linksOf(t: T, patientId: Id<"users">) {
  return await t.run(async (ctx) =>
    ctx.db
      .query("observerLinks")
      .withIndex("byPatientId", (q) => q.eq("patientId", patientId))
      .collect()
  );
}

describe("requestObservation", () => {
  test("created: новая pending-строка", async () => {
    const { t, patient, observer } = await setup();
    const res = await call(t, observer.userId, patient.userId);
    expect(res.kind).toBe("created");
    const links = await linksOf(t, patient.userId);
    expect(links).toHaveLength(1);
    expect(links[0].status).toBe("pending");
  });

  test("existing pending: повтор без новой строки", async () => {
    const { t, patient, observer } = await setup();
    await call(t, observer.userId, patient.userId);
    const res = await call(t, observer.userId, patient.userId);
    expect(res).toMatchObject({ kind: "existing", status: "pending" });
    expect(await linksOf(t, patient.userId)).toHaveLength(1);
  });

  test("existing active: noop, статус не меняется", async () => {
    const { t, patient, observer } = await setup();
    await t.run(async (ctx) => {
      await ctx.db.insert("observerLinks", {
        observerId: observer.userId,
        patientId: patient.userId,
        status: "active",
        requestedAt: NOW,
      });
    });
    const res = await call(t, observer.userId, patient.userId);
    expect(res).toMatchObject({ kind: "existing", status: "active" });
    const links = await linksOf(t, patient.userId);
    expect(links).toHaveLength(1);
    expect(links[0].status).toBe("active");
  });

  test("cooldown: declined менее 24 часов назад", async () => {
    const { t, patient, observer } = await setup();
    await t.run(async (ctx) => {
      await ctx.db.insert("observerLinks", {
        observerId: observer.userId,
        patientId: patient.userId,
        status: "declined",
        requestedAt: NOW - 1000,
        respondedAt: NOW - 500,
      });
    });
    const res = await call(t, observer.userId, patient.userId);
    expect(res.kind).toBe("cooldown");
    const after = await call(t, observer.userId, patient.userId, NOW + DECLINE_COOLDOWN_MS + 1000);
    expect(after.kind).toBe("created");
  });

  test("cap: 20 живых pending у пациента", async () => {
    const { t, patient, observer } = await setup();
    await t.run(async (ctx) => {
      for (let i = 0; i < MAX_PENDING_PER_PATIENT; i++) {
        const other = await ctx.db.insert("users", {});
        await ctx.db.insert("observerLinks", {
          observerId: other,
          patientId: patient.userId,
          status: "pending",
          requestedAt: NOW,
        });
      }
    });
    const res = await call(t, observer.userId, patient.userId);
    expect(res.kind).toBe("cap");
    expect(await linksOf(t, patient.userId)).toHaveLength(MAX_PENDING_PER_PATIENT);
  });

  test("forbidden: наблюдатель совпадает с пациентом", async () => {
    const { t, patient } = await setup();
    const res = await call(t, patient.userId, patient.userId);
    expect(res.kind).toBe("forbidden");
    expect(await linksOf(t, patient.userId)).toHaveLength(0);
  });

  test("ни один вызов не создаёт строку со status active", async () => {
    const { t, patient, observer } = await setup();
    await call(t, observer.userId, patient.userId);
    await call(t, observer.userId, patient.userId);
    await call(t, patient.userId, patient.userId);
    const all = await t.run(async (ctx) => ctx.db.query("observerLinks").collect());
    expect(all.filter((l) => l.status === "active")).toHaveLength(0);
  });
});
