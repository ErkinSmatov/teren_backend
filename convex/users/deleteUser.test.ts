import { describe, expect, test } from "vitest";
import { anyApi } from "convex/server";
import type { Id } from "../_generated/dataModel";
import { makeTest } from "../test.setup";
import { listVisibleNotes } from "../utils/doctor/notes";
import { asSession, seedDoctorAccount, seedPhonePatient } from "../test.fixtures";

const NOW = new Date("2026-11-26T10:00:00Z").getTime();
const PHONE = "+77011234567";
const OTHER_PHONE = "+77019998877";

type T = ReturnType<typeof makeTest>;

async function seedRow(
  t: T,
  doctorUserId: Id<"users">,
  status: "awaiting_code" | "awaiting_install" | "awaiting_patient" | "expired",
  extra: { phone?: string; linkId?: Id<"observerLinks"> } = {},
) {
  return await t.run(async (ctx) => {
    return await ctx.db.insert("phoneConnections", {
      doctorUserId,
      phoneMasked: "+7 *** ***-45-67",
      status,
      sendState: "sent",
      attempts: 0,
      createdAt: NOW,
      expiresAt: NOW + 1000,
      ...extra,
    });
  });
}

const exists = (t: T, id: Id<"phoneConnections">) =>
  t.run(async (ctx) => (await ctx.db.get(id)) !== null);

const remove = (t: T, userId: Id<"users">, sessionId: Id<"authSessions">) =>
  asSession(t, userId, sessionId).mutation(anyApi.users.deleteUser.default as never, {} as never);

describe("deleteUser: phoneConnections (WR-05)", () => {
  test("врач удаляет аккаунт: все его строки удалены, строка другого врача на тот же номер осталась", async () => {
    const t = makeTest();
    const a = await seedDoctorAccount(t, { email: "a@x.kz", withClinic: true });
    const b = await seedDoctorAccount(t, { email: "b@x.kz", withClinic: true });
    const link = await t.run(async (ctx) => {
      const patientId = await ctx.db.insert("users", {});
      return await ctx.db.insert("observerLinks", {
        observerId: a.userId,
        patientId,
        status: "pending",
        requestedAt: NOW,
      });
    });
    const r1 = await seedRow(t, a.userId, "awaiting_code", { phone: PHONE });
    const r2 = await seedRow(t, a.userId, "awaiting_install", { phone: PHONE });
    const r3 = await seedRow(t, a.userId, "awaiting_patient", { linkId: link });
    const r4 = await seedRow(t, a.userId, "expired");
    const rb = await seedRow(t, b.userId, "awaiting_install", { phone: PHONE });

    await remove(t, a.userId, a.sessionId);

    for (const id of [r1, r2, r3, r4]) expect(await exists(t, id)).toBe(false);
    expect(await exists(t, rb)).toBe(true);
    expect(await t.run(async (ctx) => await ctx.db.get(a.userId))).toBeNull();
  });

  test("пациент удаляет аккаунт: удалены строки по его связи и по его подтверждённому номеру", async () => {
    const t = makeTest();
    const a = await seedDoctorAccount(t, { email: "a@x.kz", withClinic: true });
    const b = await seedDoctorAccount(t, { email: "b@x.kz", withClinic: true });
    const p = await seedPhonePatient(t, PHONE, { verified: true });
    const link = await t.run(async (ctx) => {
      return await ctx.db.insert("observerLinks", {
        observerId: a.userId,
        patientId: p.userId,
        status: "pending",
        requestedAt: NOW,
      });
    });
    const byLink = await seedRow(t, a.userId, "awaiting_patient", { linkId: link });
    const byPhone = await seedRow(t, b.userId, "awaiting_install", { phone: PHONE });
    const otherPhone = await seedRow(t, a.userId, "awaiting_install", { phone: OTHER_PHONE });

    await remove(t, p.userId, p.sessionId);

    expect(await exists(t, byLink)).toBe(false);
    expect(await exists(t, byPhone)).toBe(false);
    expect(await exists(t, otherPhone)).toBe(true);
    expect(await t.run(async (ctx) => await ctx.db.get(link))).toBeNull();
  });

  test("номер без phoneVerificationTime: строки других врачей не трогаются, строки по связям удаляются", async () => {
    const t = makeTest();
    const a = await seedDoctorAccount(t, { email: "a@x.kz", withClinic: true });
    const p = await seedPhonePatient(t, PHONE, { verified: false });
    const link = await t.run(async (ctx) => {
      return await ctx.db.insert("observerLinks", {
        observerId: a.userId,
        patientId: p.userId,
        status: "pending",
        requestedAt: NOW,
      });
    });
    const byLink = await seedRow(t, a.userId, "awaiting_patient", { linkId: link });
    const byPhone = await seedRow(t, a.userId, "awaiting_install", { phone: PHONE });

    await remove(t, p.userId, p.sessionId);

    expect(await exists(t, byLink)).toBe(false);
    expect(await exists(t, byPhone)).toBe(true);
  });

  test("пользователь без строк: удаление проходит, users и observerLinks удалены", async () => {
    const t = makeTest();
    const a = await seedDoctorAccount(t, { email: "a@x.kz", withClinic: true });
    const p = await seedPhonePatient(t, PHONE, { verified: true });
    const link = await t.run(async (ctx) => {
      return await ctx.db.insert("observerLinks", {
        observerId: a.userId,
        patientId: p.userId,
        status: "active",
        requestedAt: NOW,
        confirmedAt: NOW,
      });
    });

    await remove(t, p.userId, p.sessionId);

    expect(await t.run(async (ctx) => await ctx.db.get(p.userId))).toBeNull();
    expect(await t.run(async (ctx) => await ctx.db.get(link))).toBeNull();
  });
});

function requireClinic(id: Id<"clinics"> | undefined): Id<"clinics"> {
  if (!id) throw new Error("clinic expected");
  return id;
}

describe("deleteUser: doctorNotes (82-06)", () => {
  async function seedNotes() {
    const t = makeTest();
    const a = await seedDoctorAccount(t, { email: "a@x.kz", withClinic: true });
    const b = await seedDoctorAccount(t, { email: "b@x.kz", clinicId: a.clinicId });
    const p = await seedPhonePatient(t, PHONE, { verified: true });
    await t.run(async (ctx) => {
      for (let i = 0; i < 3; i++) {
        await ctx.db.insert("doctorNotes", {
          patientId: p.userId,
          authorUserId: a.userId,
          clinicId: requireClinic(a.clinicId),
          text: `n${i}`,
          createdAt: NOW + i,
        });
      }
    });
    return { t, a, b, p };
  }

  test("удаление пациента удаляет его заметки", async () => {
    const { t, p } = await seedNotes();
    await remove(t, p.userId, p.sessionId);
    const left = await t.run(async (ctx) => await ctx.db.query("doctorNotes").collect());
    expect(left).toHaveLength(0);
  });

  test("удаление врача-автора оставляет заметки, автор null", async () => {
    const { t, a, b, p } = await seedNotes();
    await remove(t, a.userId, a.sessionId);
    const notes = await t.run(async (ctx) =>
      listVisibleNotes(ctx, { userId: b.userId, clinicId: requireClinic(b.clinicId) }, p.userId),
    );
    expect(notes).toHaveLength(3);
    expect(notes.every((n) => n.authorName === null)).toBe(true);
  });
});
