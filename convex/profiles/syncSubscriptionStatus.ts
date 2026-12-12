import { getAuthUserId } from "@convex-dev/auth/server";
import { z } from "zod/v4";
import { revenueCatConfig } from "../../config/revenueCatConfig";
import { internal } from "../_generated/api";
import { action } from "../_generated/server";
import logError from "@/lib/utils/logError";

/** Нужная нам часть ответа RevenueCat GET /v1/subscribers/{id}. */
const subscriberSchema = z.object({
  subscriber: z.object({
    entitlements: z.record(
      z.string(),
      z.object({ expires_date: z.string().nullable() }),
    ),
  }),
});

/** Активна ли подписка: без даты окончания (пожизненная) или дата впереди. */
function isActive(expiresDate: string | null | undefined, now: number) {
  if (expiresDate === undefined) return false;
  return expiresDate === null || Date.parse(expiresDate) > now;
}

/**
 * Сверяет статус Pro с RevenueCat (id подписчика = id пользователя).
 * Ошибки только логируются: клиент вызывает это в фоне после покупки.
 */
export const syncSubscriptionStatus = action({
  args: {},
  handler: async (ctx) => {
    try {
      const userId = await getAuthUserId(ctx);
      if (userId === null) throw new Error("Unauthorized");
      const secret = process.env.REVENUECAT_SECRET_KEY;
      if (!secret) throw new Error("REVENUECAT_SECRET_KEY is not set");

      const res = await fetch(
        `https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(userId)}`,
        { headers: { Authorization: `Bearer ${secret}` } },
      );
      if (!res.ok) throw new Error(`RevenueCat ${res.status}`);

      const { subscriber } = subscriberSchema.parse(await res.json());
      const entitlement = subscriber.entitlements[
        revenueCatConfig.entitlementId
      ] as { expires_date: string | null } | undefined;

      await ctx.runMutation(internal.profiles.updateProStatus.default, {
        userId,
        isPro: isActive(entitlement?.expires_date, Date.now()),
      });
    } catch (error) {
      logError("syncSubscriptionStatus", error);
    }
  },
});

export default syncSubscriptionStatus;
