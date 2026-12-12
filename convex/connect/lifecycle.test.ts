// Жизненный цикл строк phoneConnections вместе со связью (Фаза 81, план 09).
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Id } from "../_generated/dataModel";
import { api, internal } from "../_generated/api";
import { makeTest } from "../test.setup";
import { asSession, seedAppUser, seedPhonePatient } from "../test.fixtures";
import { requestObservation } from "../observers/utils/requestObservation";
import { PENDING_EXPIRY_MS } from "@/lib/observers/linkStatus";

type T = ReturnType<typeof makeTest>;

const NOW = Date.UTC(2026, 5, 10, 12, 0, 0);
const DAY = 24 * 60 * 60 * 1000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

// Врач (observer), пациент с pending-связью и строкой awaiting_patient.
async function setup() {
  const t = makeTest();
  const patient = await seedPhonePatient(t, "+77011234567", { verified: true });
  const doctor = await seedAppUser(t);
  const { linkId, rowId } = await t.run(async (ctx) => {
    const res = await requestObservation(ctx, {
      observerId: doctor.userId,
      patientId: patient.userId,
      now: NOW,
    });
    if (res.kind !== "created") throw new Error("link not created");
    const rowId = await ctx.db.insert("phoneConnections", {
      doctorUserId: doctor.userId,
      phoneMasked: "+7 *** ***-45-67",
      status: "awaiting_patient",
      sendState: "sent",
      attempts: 0,
      createdAt: NOW,
      confirmedAt: NOW,
      expiresAt: NOW + PENDING_EXPIRY_MS,
      linkId: res.linkId,
    });
    return { linkId: res.linkId, rowId };
  });
  return { t, patient, doctor, linkId, rowId };
}

const getRow = (t: T, id: Id<"phoneConnections">) =>
  t.run(async (ctx) => await ctx.db.get(id));
const getLink = (t: T, id: Id<"observerLinks">) =>
  t.run(async (ctx) => await ctx.db.get(id));

describe("жизненный цикл phoneConnections", () => {
  test("accept удаляет строку, связь active", async () => {
    const { t, patient, linkId, rowId } = await setup();
    await asSession(t, patient.userId, patient.sessionId).mutation(
      api.observers.respondToRequest.default,
      { linkId, decision: "accept" }
    );
    expect(await getRow(t, rowId)).toBeNull();
    expect((await getLink(t, linkId))?.status).toBe("active");
  });

  test("decline удаляет строку", async () => {
    const { t, patient, linkId, rowId } = await setup();
    await asSession(t, patient.userId, patient.sessionId).mutation(
      api.observers.respondToRequest.default,
      { linkId, decision: "decline" }
    );
    expect(await getRow(t, rowId)).toBeNull();
    expect((await getLink(t, linkId))?.status).toBe("declined");
  });

  test("cancelRequest наблюдателя удаляет строку", async () => {
    const { t, doctor, linkId, rowId } = await setup();
    await asSession(t, doctor.userId, doctor.sessionId).mutation(
      api.observers.cancelRequest.default,
      { linkId }
    );
    expect(await getRow(t, rowId)).toBeNull();
    expect((await getLink(t, linkId))?.status).toBe("revoked");
  });

  test("expirePendingLinks: строка expired без номера, маска и +7 дней", async () => {
    const { t, linkId, rowId } = await setup();
    vi.setSystemTime(NOW + PENDING_EXPIRY_MS + 60 * 1000);
    const now = Date.now();
    await t.mutation(internal.observers.expirePendingLinks.default, {});
    expect((await getLink(t, linkId))?.status).toBe("expired");
    const row = await getRow(t, rowId);
    expect(row?.status).toBe("expired");
    expect(row?.phone).toBeUndefined();
    expect(row?.phoneMasked).toBe("+7 *** ***-45-67");
    expect(row?.expiresAt).toBe(now + 7 * DAY);
  });

  test("respondToRequest на просроченный pending: строка expired", async () => {
    const { t, patient, linkId, rowId } = await setup();
    vi.setSystemTime(NOW + PENDING_EXPIRY_MS + 60 * 1000);
    const now = Date.now();
    await asSession(t, patient.userId, patient.sessionId).mutation(
      api.observers.respondToRequest.default,
      { linkId, decision: "accept" }
    );
    const row = await getRow(t, rowId);
    expect(row?.status).toBe("expired");
    expect(row?.expiresAt).toBe(now + 7 * DAY);
  });

  test("связь без строк phoneConnections обрабатывается как раньше", async () => {
    const t = makeTest();
    const patient = await seedPhonePatient(t, "+77011234567", { verified: true });
    const observer = await seedAppUser(t);
    const linkId = await t.run(async (ctx) => {
      const res = await requestObservation(ctx, {
        observerId: observer.userId,
        patientId: patient.userId,
        now: NOW,
      });
      if (res.kind !== "created") throw new Error("link not created");
      return res.linkId;
    });
    await asSession(t, patient.userId, patient.sessionId).mutation(
      api.observers.respondToRequest.default,
      { linkId, decision: "accept" }
    );
    expect((await getLink(t, linkId))?.status).toBe("active");
  });
});
