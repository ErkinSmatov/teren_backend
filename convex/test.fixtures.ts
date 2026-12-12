import type { Id } from "./_generated/dataModel";
import { NEW_PROFILE } from "./profiles/defaultProfile";
import type { makeTest } from "./test.setup";

type T = ReturnType<typeof makeTest>;

export type SeedDoctorOpts = {
  email: string;
  // null = без строки doctors; по умолчанию "verified".
  doctorStatus?: "pending" | "verified" | "rejected" | null;
  clinicRole?: "owner" | "doctor" | "admin";
  withClinic?: boolean;
  twoFactor?: "none" | "valid" | "expired";
  platformAdmin?: boolean;
  // По умолчанию true: authAccounts provider "doctor-password".
  doctorAccount?: boolean;
  // Присоединить врача к существующей клинике вместо создания новой.
  clinicId?: Id<"clinics">;
};

export type SeededDoctor = {
  userId: Id<"users">;
  sessionId: Id<"authSessions">;
  doctorId?: Id<"doctors">;
  clinicId?: Id<"clinics">;
};

const DAY = 24 * 60 * 60 * 1000;

export async function seedDoctorAccount(
  t: T,
  opts: SeedDoctorOpts
): Promise<SeededDoctor> {
  const doctorStatus = opts.doctorStatus === undefined ? "verified" : opts.doctorStatus;
  return await t.run(async (ctx) => {
    const now = Date.now();
    const userId = await ctx.db.insert("users", {});
    const sessionId = await ctx.db.insert("authSessions", {
      userId,
      expirationTime: now + 30 * DAY,
    });
    if (opts.doctorAccount !== false) {
      await ctx.db.insert("authAccounts", {
        userId,
        provider: "doctor-password",
        providerAccountId: opts.email,
      });
    }
    let clinicId: Id<"clinics"> | undefined = opts.clinicId;
    if (!clinicId && opts.withClinic) {
      clinicId = await ctx.db.insert("clinics", {
        name: "Test Clinic",
        nameNormalized: "test clinic",
        createdAt: now,
        createdBy: userId,
      });
    }
    let doctorId: Id<"doctors"> | undefined;
    if (doctorStatus !== null) {
      doctorId = await ctx.db.insert("doctors", {
        userId,
        fullName: "Test Doctor",
        clinic: "Test Clinic",
        status: doctorStatus,
        origin: "web",
        email: opts.email,
        createdAt: now,
        ...(clinicId ? { clinicId } : {}),
        ...(clinicId ? { clinicRole: opts.clinicRole ?? "doctor" } : {}),
      });
    }
    const tf = opts.twoFactor ?? "none";
    if (tf !== "none") {
      await ctx.db.insert("doctorSessions", {
        sessionId,
        userId,
        verifiedAt: now - 1000,
        expiresAt: tf === "valid" ? now + 12 * 60 * 60 * 1000 : now - 1000,
      });
    }
    if (opts.platformAdmin) {
      await ctx.db.insert("platformAdmins", { userId, createdAt: now });
    }
    return { userId, sessionId, doctorId, clinicId };
  });
}

export async function seedPatientLink(
  t: T,
  observerId: Id<"users">,
  status: "pending" | "active" | "revoked"
): Promise<{ patientId: Id<"users"> }> {
  return await t.run(async (ctx) => {
    const now = Date.now();
    const patientId = await ctx.db.insert("users", {});
    await ctx.db.insert("observerLinks", {
      observerId,
      patientId,
      status,
      requestedAt: now,
      ...(status === "active" ? { confirmedAt: now } : {}),
    });
    return { patientId };
  });
}

// Наблюдатель из приложения: пользователь с сессией, без телефона и профиля.
export async function seedAppUser(
  t: T
): Promise<{ userId: Id<"users">; sessionId: Id<"authSessions"> }> {
  return await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", {});
    const sessionId = await ctx.db.insert("authSessions", {
      userId,
      expirationTime: Date.now() + 30 * DAY,
    });
    return { userId, sessionId };
  });
}

export type SeedPhonePatientOpts = {
  verified: boolean;
  provider?: "whatsapp-otp" | "telegram-otp";
  observerCode?: string;
  pushToken?: boolean;
};

// Пациент, вошедший по телефону. verified = true: телефон подтверждён OTP
// (users.phoneVerificationTime и authAccounts.phoneVerified выставлены).
export async function seedPhonePatient(
  t: T,
  phone: string,
  opts: SeedPhonePatientOpts
): Promise<{ userId: Id<"users">; sessionId: Id<"authSessions"> }> {
  return await t.run(async (ctx) => {
    const now = Date.now();
    const userId = await ctx.db.insert("users", {
      phone,
      ...(opts.verified ? { phoneVerificationTime: now } : {}),
    });
    await ctx.db.insert("authAccounts", {
      userId,
      provider: opts.provider ?? "whatsapp-otp",
      providerAccountId: phone,
      ...(opts.verified ? { phoneVerified: phone } : {}),
    });
    await ctx.db.insert("profiles", {
      userId,
      ...NEW_PROFILE,
      ...(opts.observerCode ? { observerCode: opts.observerCode } : {}),
    });
    if (opts.pushToken) {
      await ctx.db.insert("pushTokens", {
        userId,
        expoPushToken: "ExponentPushToken[test]",
        platform: "ios",
        timezoneOffsetMinutes: 0,
        updatedAt: now,
      });
    }
    const sessionId = await ctx.db.insert("authSessions", {
      userId,
      expirationTime: now + 30 * DAY,
    });
    return { userId, sessionId };
  });
}

export function asSession(t: T, userId: Id<"users">, sessionId: Id<"authSessions">) {
  return t.withIdentity({ subject: userId + "|" + sessionId });
}

export type SeedPatientDataOpts = {
  name?: string;
  timezoneOffsetMinutes?: number;
};

const MACROS = { calories: 300, protein: 20, fat: 10, carbs: 30 };
const MICROS = { score: 5, fiber: 3, sugar: 4, sodium: 200 };

function dateKeyDaysAgo(now: number, daysAgo: number, tzOffsetMinutes: number) {
  const local = new Date(now - daysAgo * DAY - tzOffsetMinutes * 60_000);
  return local.toISOString().slice(0, 10);
}

// Пациент с полным набором данных для тестов TerenDesk (фаза 82).
// Время относительно Date.now(): тесты ставят vi.setSystemTime.
export async function seedPatientData(
  t: T,
  patientId: Id<"users">,
  opts: SeedPatientDataOpts = {}
): Promise<{
  mealId: Id<"meals">;
  photoStorageId: Id<"_storage">;
  mealItemId: Id<"mealItems">;
}> {
  const tz = opts.timezoneOffsetMinutes ?? 0;
  return await t.run(async (ctx) => {
    const now = Date.now();
    if (opts.name !== undefined) await ctx.db.patch(patientId, { name: opts.name });

    const profileData = {
      measurementSystem: "metric" as const,
      sex: "female" as const,
      birthDate: new Date(1990, 0, 15).getTime(),
      height: 1.7,
      weight: 70,
      weeklyWorkouts: "3-5" as const,
      activityLevel: "medium" as const,
      liftingExperience: "none" as const,
      cardioExperience: "beginner" as const,
      goalTrack: "glucometer" as const,
      glucometerType: "diabetes2" as const,
      goal: "maintain" as const,
      targetWeight: 70,
      weightChangeRate: 0.5,
      training: "cardio" as const,
    };
    const existing = await ctx.db
      .query("profiles")
      .withIndex("byUserId", (q) => q.eq("userId", patientId))
      .first();
    if (existing) {
      await ctx.db.patch(existing._id, {
        data: profileData,
        timezoneOffsetMinutes: tz,
      });
    } else {
      await ctx.db.insert("profiles", {
        userId: patientId,
        ...NEW_PROFILE,
        hasCompletedOnboarding: true,
        data: profileData,
        timezoneOffsetMinutes: tz,
      });
    }

    const photoStorageId = await ctx.storage.store(new Blob(["x"]));
    const eatenAt = now - 2 * 60 * 60 * 1000;
    const mealId = await ctx.db.insert("meals", {
      userId: patientId,
      status: "done",
      name: "Тестовое блюдо",
      photoStorageId,
      confirmedItems: [{ name: "rice", nameRu: "рис", grams: 150 }],
      totalMacros: MACROS,
      eatenAt,
    });
    await ctx.db.insert("meals", {
      userId: patientId,
      status: "deleted",
      name: "Удалённое блюдо",
      confirmedItems: [{ name: "apple", grams: 100 }],
      totalMacros: MACROS,
      eatenAt: now - 3 * 60 * 60 * 1000,
    });

    const foodId = await ctx.db.insert("foods", {
      identity: { source: "off", id: "test-food" },
      name: { en: "rice", ru: "рис" },
      macroNutrients: { protein: 7, fat: 1, carbs: 80 },
      nutrients: {},
      hasEmbedding: false,
    });
    const zeros = (keys: string[]) =>
      Object.fromEntries(keys.map((k) => [k, 0]));
    const mealItemId = await ctx.db.insert("mealItems", {
      mealId,
      foodId,
      grams: 150,
      macrosPer100g: { calories: 130, protein: 2.7, fat: 0.3, carbs: 28 },
      microsPer100g: MICROS,
      nutrientsPer100g: {
        carbs: zeros(["total", "net", "fiber", "sugar"]),
        fats: zeros([
          "total",
          "saturated",
          "monounsaturated",
          "polyunsaturated",
          "trans",
          "cholesterol",
        ]),
        protein: zeros(["total", "leucine", "isoleucine", "valine", "tryptophan"]),
        vitamins: zeros(["a", "b12", "b9", "c", "d", "e", "k"]),
        minerals: zeros([
          "sodium",
          "potassium",
          "magnesium",
          "calcium",
          "iron",
          "zinc",
        ]),
        other: zeros(["water", "caffeine", "alcohol"]),
      } as never,
    });

    const HOUR = 60 * 60 * 1000;
    const glucose: [number, "mmol/L" | "mg/dL", number][] = [
      [5.4, "mmol/L", 1],
      [6.1, "mmol/L", 5],
      [110, "mg/dL", 9],
    ];
    for (const [value, unit, hoursAgo] of glucose) {
      await ctx.db.insert("glucoseReadings", {
        userId: patientId,
        value,
        unit,
        recordedAt: now - hoursAgo * HOUR,
        source: "manual",
      });
    }
    for (const hoursAgo of [2, 26]) {
      await ctx.db.insert("bloodPressureReadings", {
        userId: patientId,
        systolic: 120,
        diastolic: 80,
        pulse: 70,
        recordedAt: now - hoursAgo * HOUR,
      });
    }
    for (const daysAgo of [1, 3]) {
      await ctx.db.insert("weightEntries", {
        userId: patientId,
        weight: 70 + daysAgo * 0.1,
        recordedAt: now - daysAgo * DAY,
      });
    }
    for (const daysAgo of [0, 1, 2]) {
      const date = dateKeyDaysAgo(now, daysAgo, tz);
      await ctx.db.insert("movementData", {
        userId: patientId,
        date,
        steps: 5000 + daysAgo * 100,
        activeEnergyKcal: 200,
        distanceMeters: 4000,
      });
      await ctx.db.insert("dailyAggregates", {
        userId: patientId,
        date,
        timezoneOffsetMinutes: tz,
        mealsCount: 1,
        calories: MACROS.calories,
        protein: MACROS.protein,
        carbs: MACROS.carbs,
        fat: MACROS.fat,
        steps: 5000 + daysAgo * 100,
        activeEnergyKcal: 200,
        distanceMeters: 4000,
        updatedAt: now,
      });
    }

    return { mealId, photoStorageId, mealItemId };
  });
}
