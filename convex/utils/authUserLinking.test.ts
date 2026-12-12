import { describe, expect, test } from "vitest";
import { makeTest } from "../test.setup";
import {
  createOrUpdateUserWithDoctorIsolation,
  type CreateOrUpdateUserArgs,
} from "./authUserLinking";

function args(
  providerId: string,
  type: "oauth" | "credentials" | "email" | "phone" | "verification",
  profile: Record<string, unknown>,
  existingUserId: CreateOrUpdateUserArgs["existingUserId"] = null
): CreateOrUpdateUserArgs {
  return {
    existingUserId,
    type,
    provider: { id: providerId, type } as unknown as CreateOrUpdateUserArgs["provider"],
    profile,
  } as CreateOrUpdateUserArgs;
}

describe("createOrUpdateUserWithDoctorIsolation", () => {
  test("doctor-password без existingUserId: users без email", async () => {
    const t = makeTest();
    const row = await t.run(async (ctx) => {
      const id = await createOrUpdateUserWithDoctorIsolation(
        ctx,
        args("doctor-password", "credentials", { email: "d@x.kz" })
      );
      return await ctx.db.get(id);
    });
    expect(row).not.toBeNull();
    expect(row).not.toHaveProperty("email");
    expect(row).not.toHaveProperty("emailVerificationTime");
  });

  test("doctor-password с existingUserId: тот же id, email не пишется", async () => {
    const t = makeTest();
    const res = await t.run(async (ctx) => {
      const existing = await ctx.db.insert("users", {});
      const id = await createOrUpdateUserWithDoctorIsolation(
        ctx,
        args("doctor-password", "credentials", { email: "d@x.kz" }, existing)
      );
      return { same: id === existing, row: await ctx.db.get(existing) };
    });
    expect(res.same).toBe(true);
    expect(res.row).not.toHaveProperty("email");
  });

  test("resend-otp на email врача: создаётся новый пользователь", async () => {
    const t = makeTest();
    const res = await t.run(async (ctx) => {
      const doctorUser = await ctx.db.insert("users", {});
      await ctx.db.insert("authAccounts", {
        userId: doctorUser,
        provider: "doctor-password",
        providerAccountId: "d@x.kz",
      });
      const id = await createOrUpdateUserWithDoctorIsolation(
        ctx,
        args("resend-otp", "email", { email: "d@x.kz", emailVerified: true })
      );
      return { id, doctorUser };
    });
    expect(res.id).not.toBe(res.doctorUser);
  });

  test("google с подтверждённым email пациента: линковка к пациенту", async () => {
    const t = makeTest();
    const res = await t.run(async (ctx) => {
      const patient = await ctx.db.insert("users", {
        email: "p@x.kz",
        emailVerificationTime: 1,
      });
      const id = await createOrUpdateUserWithDoctorIsolation(
        ctx,
        args("google", "oauth", { email: "p@x.kz", emailVerified: true })
      );
      return { id, patient };
    });
    expect(res.id).toBe(res.patient);
  });

  test("google без совпадений: новый пользователь с email", async () => {
    const t = makeTest();
    const row = await t.run(async (ctx) => {
      const id = await createOrUpdateUserWithDoctorIsolation(
        ctx,
        args("google", "oauth", { email: "n@x.kz", emailVerified: true })
      );
      return await ctx.db.get(id);
    });
    expect(row?.email).toBe("n@x.kz");
  });

  test("existingUserId у не-врачебного провайдера: patch и тот же id", async () => {
    const t = makeTest();
    const res = await t.run(async (ctx) => {
      const existing = await ctx.db.insert("users", { name: "A" });
      const id = await createOrUpdateUserWithDoctorIsolation(
        ctx,
        args("google", "oauth", { name: "B" }, existing)
      );
      return { same: id === existing, row: await ctx.db.get(existing) };
    });
    expect(res.same).toBe(true);
    expect(res.row?.name).toBe("B");
  });
});
