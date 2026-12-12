import type { Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { STEPS_GOAL_PER_DAY } from "@/lib/doctor/goals";

export type ProfileView = {
  name: string | undefined;
  age: number | null;
  sex: "male" | "female" | null;
  heightCm: number | null;
  weightKg: number | null;
  goalTrack: string | null;
  targets: { calories: number; protein: number; fat: number; carbs: number } | null;
  stepsGoal: number;
};

function ageFromBirthDate(birthDate: number, now: number): number {
  const birth = new Date(birthDate);
  const current = new Date(now);
  let age = current.getUTCFullYear() - birth.getUTCFullYear();
  const monthDiff = current.getUTCMonth() - birth.getUTCMonth();
  if (
    monthDiff < 0 ||
    (monthDiff === 0 && current.getUTCDate() < birth.getUTCDate())
  ) {
    age -= 1;
  }
  return Math.max(age, 0);
}

/**
 * Профиль пациента для карточки врача. Контакты пациента в результат не
 * попадают: из users читается только имя, поля выбираются явно.
 */
export async function loadProfileView(
  ctx: QueryCtx | MutationCtx,
  patientId: Id<"users">,
  now: number
): Promise<ProfileView> {
  const user = await ctx.db.get(patientId);
  const profile = await ctx.db
    .query("profiles")
    .withIndex("byUserId", (q) => q.eq("userId", patientId))
    .first();
  const lastWeight = await ctx.db
    .query("weightEntries")
    .withIndex("byUserIdAndRecordedAt", (q) =>
      q.eq("userId", patientId).lte("recordedAt", now)
    )
    .order("desc")
    .first();

  const data = profile?.data;
  return {
    name: user?.name,
    age: data ? ageFromBirthDate(data.birthDate, now) : null,
    sex: data?.sex ?? null,
    // В профиле рост хранится в метрах (расчёт ИМТ), врачу отдаётся в см.
    heightCm: data ? Math.round(data.height * 100) : null,
    weightKg: lastWeight?.weight ?? data?.weight ?? null,
    goalTrack: data?.goalTrack ?? null,
    targets: profile
      ? {
          calories: profile.targets.calories,
          protein: profile.targets.protein,
          fat: profile.targets.fat,
          carbs: profile.targets.carbs,
        }
      : null,
    stepsGoal: STEPS_GOAL_PER_DAY,
  };
}
