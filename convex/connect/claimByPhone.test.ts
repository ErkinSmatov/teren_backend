import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Id } from "../_generated/dataModel";
import { internal } from "../_generated/api";
import { makeTest } from "../test.setup";
import { seedDoctorAccount, seedPhonePatient } from "../test.fixtures";
import { PENDING_EXPIRY_MS } from "../../lib/observers/linkStatus";
import { scheduleConnectClaim } from "./utils/claimHook";
import type { CreateOrUpdateUserArgs } from "../utils/authUserLinking";
import type { MutationCtx } from "../_generated/server";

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

async function seedRow(
  t: T,
  doctorUserId: Id<"users">,
  status: "awaiting_code" | "awaiting_install",
  expiresAt: number = NOW + 30 * 24 * 3600 * 1000,
) {
  return await t.run(async (ctx) => {
    return await ctx.db.insert("phoneConnections", {
      doctorUserId,
      phone: PHONE,
      phoneMasked: "+7 *** ***-45-67",
      status,
      sendState: "sent",
      attempts: 0,
      createdAt: NOW,
      expiresAt,
    });
  });
}

const claim = (t: T, userId: Id<"users">) =>
  t.mutation(internal.connect.claimByPhone.default, { userId });

describe("claimByPhone", () => {
  test("awaiting_install + verified-пациент -> pending, строка awaiting_patient без phone, аудит", async () => {
    const t = makeTest();
    const d = await seedDoctorAccount(t, { email: "d@x.kz", withClinic: true });
    const p = await seedPhonePatient(t, PHONE, { verified: true });
    const rowId = await seedRow(t, d.userId, "awaiting_install");

    expect(await claim(t, p.userId)).toEqual({ claimed: 1 });

    const row = await t.run(async (ctx) => await ctx.db.get(rowId));
    expect(row?.status).toBe("awaiting_patient");
    expect(row?.phone).toBeUndefined();
    expect(row?.expiresAt).toBe(NOW + PENDING_EXPIRY_MS);

    const links = await t.run(async (ctx) => await ctx.db.query("observerLinks").collect());
    expect(links).toHaveLength(1);
    expect(links[0].status).toBe("pending");
    expect(links[0].requestedAt).toBe(NOW);
    expect(links[0].observerId).toBe(d.userId);
    expect(links[0].patientId).toBe(p.userId);

    const audit = await t.run(async (ctx) => await ctx.db.query("auditEvents").collect());
    const matched = audit.filter((e) => e.event === "connect_matched");
    expect(matched).toHaveLength(1);
    expect(matched[0].targetUserId).toBe(p.userId);
    expect(audit.filter((e) => e.event === "connect_link_created")).toHaveLength(1);
    expect(JSON.stringify(audit)).not.toContain(PHONE);
  });

  test("две строки от двух врачей -> claimed 2", async () => {
    const t = makeTest();
    const d1 = await seedDoctorAccount(t, { email: "d1@x.kz", withClinic: true });
    const d2 = await seedDoctorAccount(t, { email: "d2@x.kz", withClinic: true });
    const p = await seedPhonePatient(t, PHONE, { verified: true });
    await seedRow(t, d1.userId, "awaiting_install");
    await seedRow(t, d2.userId, "awaiting_install");

    expect(await claim(t, p.userId)).toEqual({ claimed: 2 });
    const links = await t.run(async (ctx) => await ctx.db.query("observerLinks").collect());
    expect(links).toHaveLength(2);
  });

  test("неподтверждённый пользователь -> claimed 0, строка не тронута", async () => {
    const t = makeTest();
    const d = await seedDoctorAccount(t, { email: "d@x.kz", withClinic: true });
    const p = await seedPhonePatient(t, PHONE, { verified: false });
    const rowId = await seedRow(t, d.userId, "awaiting_install");

    expect(await claim(t, p.userId)).toEqual({ claimed: 0 });
    const row = await t.run(async (ctx) => await ctx.db.get(rowId));
    expect(row?.status).toBe("awaiting_install");
    expect(row?.phone).toBe(PHONE);
  });

  test("awaiting_code и просроченный awaiting_install не конвертируются", async () => {
    const t = makeTest();
    const d1 = await seedDoctorAccount(t, { email: "d1@x.kz", withClinic: true });
    const d2 = await seedDoctorAccount(t, { email: "d2@x.kz", withClinic: true });
    const p = await seedPhonePatient(t, PHONE, { verified: true });
    const codeRow = await seedRow(t, d1.userId, "awaiting_code");
    const oldRow = await seedRow(t, d2.userId, "awaiting_install", NOW - 1000);

    expect(await claim(t, p.userId)).toEqual({ claimed: 0 });
    expect((await t.run(async (ctx) => await ctx.db.get(codeRow)))?.status).toBe("awaiting_code");
    expect((await t.run(async (ctx) => await ctx.db.get(oldRow)))?.status).toBe("awaiting_install");
    expect(await t.run(async (ctx) => await ctx.db.query("observerLinks").collect())).toHaveLength(0);
  });

  test("повторный вызов -> claimed 0, второй связи нет", async () => {
    const t = makeTest();
    const d = await seedDoctorAccount(t, { email: "d@x.kz", withClinic: true });
    const p = await seedPhonePatient(t, PHONE, { verified: true });
    await seedRow(t, d.userId, "awaiting_install");

    expect(await claim(t, p.userId)).toEqual({ claimed: 1 });
    expect(await claim(t, p.userId)).toEqual({ claimed: 0 });
    expect(await t.run(async (ctx) => await ctx.db.query("observerLinks").collect())).toHaveLength(1);
  });

  describe("WR-04: врач перестал проходить шлюз", () => {
    async function expectSilentDrop(
      t: T,
      patientId: Id<"users">,
      rowId: Id<"phoneConnections">,
    ) {
      expect(await claim(t, patientId)).toEqual({ claimed: 0 });
      expect(await t.run(async (ctx) => await ctx.db.get(rowId))).toBeNull();
      expect(await t.run(async (ctx) => await ctx.db.query("observerLinks").collect())).toHaveLength(0);
      expect(await scheduled(t)).toHaveLength(0);
    }

    test("врач rejected", async () => {
      const t = makeTest();
      const d = await seedDoctorAccount(t, { email: "d@x.kz", withClinic: true });
      const p = await seedPhonePatient(t, PHONE, { verified: true, pushToken: true });
      const rowId = await seedRow(t, d.userId, "awaiting_install");
      await t.run(async (ctx) => {
        await ctx.db.patch(needDoctorId(d), { status: "rejected" });
      });
      await expectSilentDrop(t, p.userId, rowId);
    });

    test("врач pending", async () => {
      const t = makeTest();
      const d = await seedDoctorAccount(t, { email: "d@x.kz", withClinic: true });
      const p = await seedPhonePatient(t, PHONE, { verified: true, pushToken: true });
      const rowId = await seedRow(t, d.userId, "awaiting_install");
      await t.run(async (ctx) => {
        await ctx.db.patch(needDoctorId(d), { status: "pending" });
      });
      await expectSilentDrop(t, p.userId, rowId);
    });

    test("врач без clinicId", async () => {
      const t = makeTest();
      const d = await seedDoctorAccount(t, { email: "d@x.kz", withClinic: true });
      const p = await seedPhonePatient(t, PHONE, { verified: true, pushToken: true });
      const rowId = await seedRow(t, d.userId, "awaiting_install");
      await t.run(async (ctx) => {
        await ctx.db.patch(needDoctorId(d), { clinicId: undefined });
      });
      await expectSilentDrop(t, p.userId, rowId);
    });

    test("строка doctors удалена", async () => {
      const t = makeTest();
      const d = await seedDoctorAccount(t, { email: "d@x.kz", withClinic: true });
      const p = await seedPhonePatient(t, PHONE, { verified: true, pushToken: true });
      const rowId = await seedRow(t, d.userId, "awaiting_install");
      await t.run(async (ctx) => {
        await ctx.db.delete(needDoctorId(d));
      });
      await expectSilentDrop(t, p.userId, rowId);
    });
  });

  test("пользователь-врач -> claimed 0", async () => {
    const t = makeTest();
    const d = await seedDoctorAccount(t, { email: "d@x.kz", withClinic: true });
    const other = await seedDoctorAccount(t, { email: "o@x.kz", withClinic: true });
    await t.run(async (ctx) => {
      await ctx.db.patch(other.userId, { phone: PHONE, phoneVerificationTime: NOW });
      await ctx.db.insert("authAccounts", {
        userId: other.userId,
        provider: "whatsapp-otp",
        providerAccountId: PHONE,
        phoneVerified: PHONE,
      });
    });
    const rowId = await seedRow(t, d.userId, "awaiting_install");

    expect(await claim(t, other.userId)).toEqual({ claimed: 0 });
    expect((await t.run(async (ctx) => await ctx.db.get(rowId)))?.status).toBe("awaiting_install");
  });
});

function hookArgs(
  providerId: string,
  type: "phone" | "verification",
  profile: Record<string, unknown>,
): CreateOrUpdateUserArgs {
  return {
    existingUserId: null,
    type,
    provider: { id: providerId, type } as unknown as CreateOrUpdateUserArgs["provider"],
    profile,
  } as CreateOrUpdateUserArgs;
}

const scheduled = (t: T) =>
  t.run(async (ctx) => await ctx.db.system.query("_scheduled_functions").collect());

describe("scheduleConnectClaim", () => {
  test("type phone (отправка кода) -> ничего не запланировано", async () => {
    const t = makeTest();
    const d = await seedDoctorAccount(t, { email: "d@x.kz", withClinic: true });
    const p = await seedPhonePatient(t, PHONE, { verified: false });
    await seedRow(t, d.userId, "awaiting_install");
    await t.run(async (ctx) => {
      await scheduleConnectClaim(
        ctx,
        hookArgs("whatsapp-otp", "phone", { phone: PHONE }),
        p.userId,
      );
    });
    expect(await scheduled(t)).toHaveLength(0);
  });

  test("verification + phoneVerified + строка есть -> запланирован claimByPhone с { userId }", async () => {
    const t = makeTest();
    const d = await seedDoctorAccount(t, { email: "d@x.kz", withClinic: true });
    const p = await seedPhonePatient(t, PHONE, { verified: true });
    await seedRow(t, d.userId, "awaiting_install");
    await t.run(async (ctx) => {
      await scheduleConnectClaim(
        ctx,
        hookArgs("whatsapp-otp", "verification", { phone: PHONE, phoneVerified: true }),
        p.userId,
      );
    });
    const jobs = await scheduled(t);
    expect(jobs).toHaveLength(1);
    expect(jobs[0].args).toEqual([{ userId: p.userId }]);
    expect(JSON.stringify(jobs)).not.toContain(PHONE);
  });

  test("verification, строки нет -> ничего не запланировано", async () => {
    const t = makeTest();
    const p = await seedPhonePatient(t, PHONE, { verified: true });
    await t.run(async (ctx) => {
      await scheduleConnectClaim(
        ctx,
        hookArgs("whatsapp-otp", "verification", { phone: PHONE, phoneVerified: true }),
        p.userId,
      );
    });
    expect(await scheduled(t)).toHaveLength(0);
  });

  test("провайдер doctor-password -> ничего", async () => {
    const t = makeTest();
    const d = await seedDoctorAccount(t, { email: "d@x.kz", withClinic: true });
    await seedRow(t, d.userId, "awaiting_install");
    await t.run(async (ctx) => {
      await scheduleConnectClaim(
        ctx,
        hookArgs("doctor-password", "verification", { phone: PHONE, phoneVerified: true }),
        d.userId,
      );
    });
    expect(await scheduled(t)).toHaveLength(0);
  });

  test("ошибка внутри -> не бросает", async () => {
    const t = makeTest();
    const p = await seedPhonePatient(t, PHONE, { verified: true });
    const brokenCtx = {
      db: {
        query: () => {
          throw new Error("boom");
        },
      },
    } as unknown as MutationCtx;
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(
      scheduleConnectClaim(
        brokenCtx,
        hookArgs("whatsapp-otp", "verification", { phone: PHONE, phoneVerified: true }),
        p.userId,
      ),
    ).resolves.toBeUndefined();
    expect(JSON.stringify(errSpy.mock.calls)).not.toContain(PHONE);
    errSpy.mockRestore();
  });
});
