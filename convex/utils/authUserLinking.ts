// Изоляция users врача от пациентов (фаза 80, D-02).
//
// Ветка не-врачебных провайдеров построчно воспроизводит дефолтную логику
// defaultCreateOrUpdateUser из @convex-dev/auth 0.0.90
// (node_modules/@convex-dev/auth/dist/server/implementation/users.js).
// Это нужно, потому что при заданном callbacks.createOrUpdateUser библиотека
// вызывает его ВМЕСТО дефолта. При обновлении библиотеки сверить заново.
//
// Врач: users создаётся без email и emailVerificationTime. Email врача живёт
// в authAccounts.providerAccountId и позже в doctors.email, поэтому дефолтная
// линковка по подтверждённому email никогда не свяжет пациента с врачом
// (и врача с пациентом).
import type { MutationCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import type { ConvexAuthConfig } from "@convex-dev/auth/server";

export const DOCTOR_PASSWORD_PROVIDER_ID = "doctor-password";

const DOCTOR_PROVIDER_IDS = new Set([
  DOCTOR_PASSWORD_PROVIDER_ID,
  "doctor-verify",
  "doctor-reset",
]);

export function isDoctorProvider(id: string): boolean {
  return DOCTOR_PROVIDER_IDS.has(id);
}

export type CreateOrUpdateUserArgs = Parameters<
  NonNullable<NonNullable<ConvexAuthConfig["callbacks"]>["createOrUpdateUser"]>
>[1];

async function uniqueUserWithVerifiedEmail(ctx: MutationCtx, email: string) {
  const users = await ctx.db
    .query("users")
    .withIndex("email", (q) => q.eq("email", email))
    .filter((q) => q.neq(q.field("emailVerificationTime"), undefined))
    .take(2);
  return users.length === 1 ? users[0] : null;
}

async function uniqueUserWithVerifiedPhone(ctx: MutationCtx, phone: string) {
  const users = await ctx.db
    .query("users")
    .withIndex("phone", (q) => q.eq("phone", phone))
    .filter((q) => q.neq(q.field("phoneVerificationTime"), undefined))
    .take(2);
  return users.length === 1 ? users[0] : null;
}

export async function createOrUpdateUserWithDoctorIsolation(
  ctx: MutationCtx,
  args: CreateOrUpdateUserArgs
): Promise<Id<"users">> {
  const existingUserId = args.existingUserId as Id<"users"> | null;

  if (isDoctorProvider(args.provider.id)) {
    if (existingUserId !== null) return existingUserId;
    return await ctx.db.insert("users", {});
  }

  const {
    emailVerified: profileEmailVerified,
    phoneVerified: profilePhoneVerified,
    ...profile
  } = args.profile;
  const provider = args.provider;
  const emailVerified =
    profileEmailVerified ??
    ((provider.type === "oauth" || provider.type === "oidc") &&
      (provider as { allowDangerousEmailAccountLinking?: boolean })
        .allowDangerousEmailAccountLinking !== false);
  const phoneVerified = profilePhoneVerified ?? false;
  // Типы 0.0.90 объявляют shouldLink, в рантайме приходят shouldLinkViaEmail/Phone.
  const flags = args as { shouldLinkViaEmail?: boolean; shouldLinkViaPhone?: boolean };
  const shouldLinkViaEmail =
    (flags.shouldLinkViaEmail ?? false) || emailVerified || provider.type === "email";
  const shouldLinkViaPhone =
    (flags.shouldLinkViaPhone ?? false) || phoneVerified || provider.type === "phone";

  let userId: Id<"users"> | null = existingUserId;
  if (existingUserId === null) {
    const existingUserWithVerifiedEmailId =
      typeof profile.email === "string" && shouldLinkViaEmail
        ? ((await uniqueUserWithVerifiedEmail(ctx, profile.email))?._id ?? null)
        : null;
    const existingUserWithVerifiedPhoneId =
      typeof profile.phone === "string" && shouldLinkViaPhone
        ? ((await uniqueUserWithVerifiedPhone(ctx, profile.phone))?._id ?? null)
        : null;

    if (
      existingUserWithVerifiedEmailId !== null &&
      existingUserWithVerifiedPhoneId !== null
    ) {
      userId = null;
    } else if (existingUserWithVerifiedEmailId !== null) {
      userId = existingUserWithVerifiedEmailId;
    } else if (existingUserWithVerifiedPhoneId !== null) {
      userId = existingUserWithVerifiedPhoneId;
    } else {
      userId = null;
    }
  }

  const userData = {
    ...(emailVerified ? { emailVerificationTime: Date.now() } : null),
    ...(phoneVerified ? { phoneVerificationTime: Date.now() } : null),
    ...profile,
  };

  if (userId !== null) {
    await ctx.db.patch(userId, userData);
    return userId;
  }
  return await ctx.db.insert("users", userData);
}
