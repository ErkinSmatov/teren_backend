import Apple, { type AppleProfile } from "@auth/core/providers/apple";
import Google from "@auth/core/providers/google";
import { convexAuth } from "@convex-dev/auth/server";
import { Anonymous } from "@convex-dev/auth/providers/Anonymous";
import { ConvexCredentials } from "@convex-dev/auth/providers/ConvexCredentials";
import { Password } from "@convex-dev/auth/providers/Password";
import { ConvexError } from "convex/values";
import { z } from "zod";
import { ResendOTP } from "./ResendOTP";
import { ResendDoctorReset, ResendDoctorVerify } from "./ResendDoctorEmail";
import {
  DOCTOR_PASSWORD_PROVIDER_ID,
  createOrUpdateUserWithDoctorIsolation,
  isDoctorProvider,
} from "./utils/authUserLinking";
import { scheduleConnectClaim } from "./connect/utils/claimHook";
import { WhatsAppOTP } from "./WhatsAppOTP";
import { TelegramOTP } from "./TelegramOTP";
import type { MutationCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { ensureProfile } from "./profiles/defaultProfile";
import testingConfig from "../config/testingConfig";

/**
 * Apple присылает имя только при первом входе, в поле user, которого
 * нет в типе AppleProfile. Потом приходят лишь sub и email.
 */
function appleAccount(
  info: AppleProfile & {
    user?: { name?: { firstName?: string; lastName?: string } };
  },
) {
  const parts = [info.user?.name?.firstName, info.user?.name?.lastName];
  const name = parts.filter(Boolean).join(" ");
  return { id: info.sub, name: name || undefined, email: info.email };
}

const emailSchema = z.email().max(254);

function normalizeEmail(raw: unknown): string {
  return emailSchema.parse(
    typeof raw === "string" ? raw.trim().toLowerCase() : "",
  );
}

// Первый фактор врача (80-05). Password.js вызывает profile() синхронно без
// await, поэтому лимиты (async runMutation) вешаются на authorize обёрткой.
const doctorPasswordBase = Password({
  id: DOCTOR_PASSWORD_PROVIDER_ID,
  verify: ResendDoctorVerify,
  reset: ResendDoctorReset,
  profile(params) {
    const email = normalizeEmail(params.email);
    return { email };
  },
  validatePasswordRequirements(password: string) {
    if (!password || password.length < 12 || password.length > 128) {
      throw new ConvexError("WEAK_PASSWORD");
    }
  },
});

export const doctorPassword: typeof doctorPasswordBase = {
  ...doctorPasswordBase,
  authorize: async (params, ctx) => {
    const flow = params.flow;
    if (flow === "signUp" || flow === "reset") {
      const email = normalizeEmail(params.email);
      const { ok } = await ctx.runMutation(
        internal.doctor.checkAuthLimit.default,
        { email, kind: flow },
      );
      if (!ok) throw new ConvexError("RATE_LIMITED");
    }
    return await doctorPasswordBase.authorize(params, ctx);
  },
};

export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({
  providers: [
    Google,
    Apple({ profile: appleAccount }),
    ResendOTP,
    doctorPassword,
    WhatsAppOTP,
    TelegramOTP,
    // Гостевой вход: создаёт настоящего пользователя без email/провайдера,
    // поэтому все auth-гейтнутые функции и <Stack.Protected> работают без правок.
    Anonymous,
    // Общий тестовый аккаунт для автотестов и ревью: один email и пароль
    // из testingConfig. Любые другие данные отклоняются.
    ConvexCredentials({
      id: "password",
      authorize: async ({ email, password }, ctx) => {
        const isTestAccount =
          email === testingConfig.testEmail &&
          password === testingConfig.testPassword;
        if (!isTestAccount) return null;
        const userId = await ctx.runMutation(
          internal.testing.getOrCreateTestUser.default,
          { email: testingConfig.testEmail },
        );
        return { userId };
      },
    }),
    // Вход для ревьюера App Store по тестовому номеру: без отправки и проверки
    // кода. Принимает только testingConfig.reviewerPhone.
    ConvexCredentials({
      id: "phone-review",
      authorize: async (credentials, ctx) => {
        if (credentials.phone !== testingConfig.reviewerPhone) return null;
        const userId = await ctx.runMutation(
          internal.testing.getOrCreateReviewerPhoneUser.default,
          { phone: testingConfig.reviewerPhone },
        );
        return { userId };
      },
    }),
  ],
  callbacks: {
    // Если задан createOrUpdateUser, библиотека НЕ вызывает
    // afterUserCreatedOrUpdated (users.js 0.0.90), поэтому создание profiles
    // пациента перенесено сюда. Врачу пациентский profiles не создаётся.
    async createOrUpdateUser(ctx, args) {
      const mctx = ctx as MutationCtx;
      const userId = await createOrUpdateUserWithDoctorIsolation(mctx, args);
      if (isDoctorProvider(args.provider.id)) return userId;

      await ensureProfile(mctx, userId);

      await scheduleConnectClaim(mctx, args, userId);
      return userId;
    },
  },
});
