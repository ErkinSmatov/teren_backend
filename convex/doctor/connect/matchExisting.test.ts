import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Id } from "../../_generated/dataModel";
import { makeTest } from "../../test.setup";
import { seedDoctorAccount, seedPhonePatient } from "../../test.fixtures";
import { findPatientByPhone } from "../../connect/utils/findPatientByPhone";
import { convertConnection } from "../../connect/utils/convertConnection";
import { PENDING_EXPIRY_MS } from "../../../lib/observers/linkStatus";
import testingConfig from "../../../config/testingConfig";

const NOW = new Date("2026-11-26T10:00:00Z").getTime();
const PHONE = "+77011234567";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

type T = ReturnType<typeof makeTest>;

function needDoctorId(d: { doctorId?: Id<"doctors"> }): Id<"doctors"> {
  if (d.doctorId === undefined) throw new Error("seed: нет doctorId");
  return d.doctorId;
}

const find = (t: T, phone: string, excludeUserId?: Id<"users">) =>
  t.run(async (ctx) => await findPatientByPhone(ctx, phone, { excludeUserId }));

async function seedRow(t: T, doctorUserId: Id<"users">, status: "awaiting_code" | "awaiting_install") {
  return await t.run(async (ctx) => {
    const id = await ctx.db.insert("phoneConnections", {
      doctorUserId,
      phone: PHONE,
      phoneMasked: "+7 *** ***-45-67",
      status,
      sendState: "sent",
      codeHash: "h",
      codeExpiresAt: NOW + 1000,
      attempts: 0,
      createdAt: NOW,
      expiresAt: NOW + 1000,
    });
    const row = await ctx.db.get(id);
    if (row === null) throw new Error("seed failed");
    return row;
  });
}

describe("findPatientByPhone", () => {
  test("подтверждённый whatsapp-otp пациент находится", async () => {
    const t = makeTest();
    const p = await seedPhonePatient(t, PHONE, { verified: true });
    expect(await find(t, PHONE)).toBe(p.userId);
  });

  test("подтверждённый telegram-otp пациент находится", async () => {
    const t = makeTest();
    const p = await seedPhonePatient(t, PHONE, { verified: true, provider: "telegram-otp" });
    expect(await find(t, PHONE)).toBe(p.userId);
  });

  test("неподтверждённый «призрак» -> null", async () => {
    const t = makeTest();
    await seedPhonePatient(t, PHONE, { verified: false });
    expect(await find(t, PHONE)).toBeNull();
  });

  test("пользователь с doctor-аккаунтом и phone -> null", async () => {
    const t = makeTest();
    const d = await seedDoctorAccount(t, { email: "d@x.kz", withClinic: true });
    await t.run(async (ctx) => {
      await ctx.db.patch(d.userId, { phone: PHONE, phoneVerificationTime: NOW });
      await ctx.db.insert("authAccounts", {
        userId: d.userId,
        provider: "whatsapp-otp",
        providerAccountId: PHONE,
        phoneVerified: PHONE,
      });
    });
    expect(await find(t, PHONE)).toBeNull();
  });

  test("номер ревьюера -> null", async () => {
    const t = makeTest();
    await seedPhonePatient(t, testingConfig.reviewerPhone, { verified: true });
    expect(await find(t, testingConfig.reviewerPhone)).toBeNull();
  });

  test("excludeUserId исключает пользователя", async () => {
    const t = makeTest();
    const p = await seedPhonePatient(t, PHONE, { verified: true });
    expect(await find(t, PHONE, p.userId)).toBeNull();
  });

  test("из нескольких выбирается с наибольшим phoneVerificationTime", async () => {
    const t = makeTest();
    const a = await seedPhonePatient(t, PHONE, { verified: true });
    const b = await seedPhonePatient(t, PHONE, { verified: true });
    await t.run(async (ctx) => {
      await ctx.db.patch(a.userId, { phoneVerificationTime: NOW - 5000 });
      await ctx.db.patch(b.userId, { phoneVerificationTime: NOW - 1000 });
    });
    expect(await find(t, PHONE)).toBe(b.userId);
  });
});

describe("convertConnection", () => {
  test("новый пациент -> awaiting_patient, pending, phone и codeHash удалены, аудит без номера", async () => {
    const t = makeTest();
    const d = await seedDoctorAccount(t, { email: "d@x.kz", withClinic: true });
    const p = await seedPhonePatient(t, PHONE, { verified: true });
    const row = await seedRow(t, d.userId, "awaiting_code");

    const res = await t.run(async (ctx) => await convertConnection(ctx, row, p.userId, NOW));
    expect(res).toBe("awaiting_patient");

    const after = await t.run(async (ctx) => await ctx.db.get(row._id));
    expect(after?.status).toBe("awaiting_patient");
    expect(after?.phone).toBeUndefined();
    expect(after?.codeHash).toBeUndefined();
    expect(after?.codeExpiresAt).toBeUndefined();
    expect(after?.expiresAt).toBe(NOW + PENDING_EXPIRY_MS);

    const links = await t.run(async (ctx) => await ctx.db.query("observerLinks").collect());
    expect(links).toHaveLength(1);
    expect(links[0].status).toBe("pending");
    expect(links[0].requestedAt).toBe(NOW);
    expect(after?.linkId).toBe(links[0]._id);

    const audit = await t.run(async (ctx) => await ctx.db.query("auditEvents").collect());
    const created = audit.filter((e) => e.event === "connect_link_created");
    expect(created).toHaveLength(1);
    expect(created[0].actorUserId).toBe(d.userId);
    expect(created[0].targetUserId).toBe(p.userId);
    expect(JSON.stringify(audit)).not.toContain(PHONE);
  });

  test("существующий pending -> awaiting_patient без второго аудита", async () => {
    const t = makeTest();
    const d = await seedDoctorAccount(t, { email: "d@x.kz", withClinic: true });
    const p = await seedPhonePatient(t, PHONE, { verified: true });
    await t.run(async (ctx) => {
      await ctx.db.insert("observerLinks", {
        observerId: d.userId,
        patientId: p.userId,
        status: "pending",
        requestedAt: NOW - 1000,
      });
    });
    const row = await seedRow(t, d.userId, "awaiting_install");
    const res = await t.run(async (ctx) => await convertConnection(ctx, row, p.userId, NOW));
    expect(res).toBe("awaiting_patient");
    const audit = await t.run(async (ctx) => await ctx.db.query("auditEvents").collect());
    expect(audit.filter((e) => e.event === "connect_link_created")).toHaveLength(0);
  });

  test("связь уже active -> already_connected, строка удалена", async () => {
    const t = makeTest();
    const d = await seedDoctorAccount(t, { email: "d@x.kz", withClinic: true });
    const p = await seedPhonePatient(t, PHONE, { verified: true });
    await t.run(async (ctx) => {
      await ctx.db.insert("observerLinks", {
        observerId: d.userId,
        patientId: p.userId,
        status: "active",
        requestedAt: NOW - 5000,
        confirmedAt: NOW - 4000,
      });
    });
    const row = await seedRow(t, d.userId, "awaiting_code");
    const res = await t.run(async (ctx) => await convertConnection(ctx, row, p.userId, NOW));
    expect(res).toBe("already_connected");
    expect(await t.run(async (ctx) => await ctx.db.get(row._id))).toBeNull();
  });

  test("declined менее 24 ч назад -> unavailable, строка удалена", async () => {
    const t = makeTest();
    const d = await seedDoctorAccount(t, { email: "d@x.kz", withClinic: true });
    const p = await seedPhonePatient(t, PHONE, { verified: true });
    await t.run(async (ctx) => {
      await ctx.db.insert("observerLinks", {
        observerId: d.userId,
        patientId: p.userId,
        status: "declined",
        requestedAt: NOW - 5000,
        respondedAt: NOW - 1000,
      });
    });
    const row = await seedRow(t, d.userId, "awaiting_code");
    const res = await t.run(async (ctx) => await convertConnection(ctx, row, p.userId, NOW));
    expect(res).toBe("unavailable");
    expect(await t.run(async (ctx) => await ctx.db.get(row._id))).toBeNull();
  });

  test("WR-04: отозванный врач -> unavailable, связи нет, строка удалена", async () => {
    const t = makeTest();
    const d = await seedDoctorAccount(t, { email: "d@x.kz", withClinic: true });
    const p = await seedPhonePatient(t, PHONE, { verified: true });
    const row = await seedRow(t, d.userId, "awaiting_install");
    await t.run(async (ctx) => {
        await ctx.db.patch(needDoctorId(d), { status: "rejected" });
      });
    const res = await t.run(async (ctx) => await convertConnection(ctx, row, p.userId, NOW));
    expect(res).toBe("unavailable");
    expect(await t.run(async (ctx) => await ctx.db.query("observerLinks").collect())).toHaveLength(0);
    expect(await t.run(async (ctx) => await ctx.db.get(row._id))).toBeNull();
  });
});
