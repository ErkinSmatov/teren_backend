import { getAuthUserId } from "@convex-dev/auth/server";
import { mutation } from "../_generated/server";
import { Id } from "../_generated/dataModel";
import { v } from "convex/values";
import logError from "@/lib/utils/logError";
import { rateLimiter } from "../rateLimit";
import {
  REDEEM_ERRORS,
  type LinkStatus,
  type RedeemErrorCode,
} from "@/lib/observers/linkStatus";
import { requestObservation } from "./utils/requestObservation";
import { observerGuessKey } from "../connect/utils/connectHmac";

const CODE_FORMAT = /^\d{5}$/;

type RedeemResult =
  | { ok: true; linkId: Id<"observerLinks">; status: LinkStatus }
  | { ok: false; error: RedeemErrorCode };

// Старые клиенты (1.2.1(24)) ждут контракт до фазы 78: возвращается Id связи,
// ошибки бросаются как Error. Новый клиент передаёт supportsPending: true и
// получает RedeemResult. До списания лимитов (проверка формата) legacy-ветка
// бросает Error. ПОСЛЕ списания бросать нельзя: исключение откатывает записи
// rate-limiter, и подбор кода без supportsPending ничего бы не стоил (T-78-19).
// Там legacy-клиент получает null без исключения (его UI покажет «успех»).
const LEGACY_MESSAGES: Record<RedeemErrorCode, string> = {
  [REDEEM_ERRORS.notFound]: "Code not found",
  [REDEEM_ERRORS.self]: "Cannot observe yourself",
  [REDEEM_ERRORS.notAccepted]: "Code not found",
};

function failure(error: RedeemErrorCode, supportsPending: boolean): RedeemResult {
  if (!supportsPending) throw new Error(LEGACY_MESSAGES[error]);
  return { ok: false, error };
}

// Ошибка после списания лимитов: не бросаем, чтобы счётчики лимитеров остались.
function failureCharged(
  error: RedeemErrorCode,
  supportsPending: boolean
): RedeemResult {
  if (!supportsPending) return null as unknown as RedeemResult;
  return { ok: false, error };
}

function success(
  linkId: Id<"observerLinks">,
  status: LinkStatus,
  supportsPending: boolean
): RedeemResult {
  // Legacy-клиент получает голый Id, как до фазы 78 (тип подменяется намеренно).
  if (!supportsPending) return linkId as unknown as RedeemResult;
  return { ok: true, linkId, status };
}

const redeemCode = mutation({
  args: {
    code: v.string(),
    supportsPending: v.optional(v.boolean()),
  },
  handler: async (ctx, args): Promise<RedeemResult> => {
    const { code } = args;
    const supportsPending = args.supportsPending === true;
    try {
      const observerId = await getAuthUserId(ctx);
      if (observerId === null) throw new Error("Unauthorized");

      // Валидация формы кода до любого обращения к базе и до лимитов —
      // ничего не списывается, ответ неотличим от «нет такого кода».
      if (!CODE_FORMAT.test(code)) {
        return failure(REDEEM_ERRORS.notFound, supportsPending);
      }

      // Ключ без открытого кода (HMAC, 81-21); тот же ключ в
      // doctor/connect/redeemPatientCode, лимит пары общий. Без секрета отказ
      // ДО лимитов (fail closed), legacy бросает Error как при неверном формате.
      const guessKey = await observerGuessKey(observerId, code);
      if (guessKey === null) {
        return failure(REDEEM_ERRORS.notFound, supportsPending);
      }

      // Три независимых лимита, все до поиска профиля:
      // - по observerId — ограничивает одного вызывающего;
      // - по паре (observerId, code) — повторы одного аккаунта против одного кода;
      // - глобальный без key — потолок подбора 5-значного кода (100 000
      //   значений) суммарно по всем аккаунтам; per-account лимит
      //   обходится созданием новых аккаунтов.
      await rateLimiter.limit(ctx, "observerCodeGlobal", { throws: true });
      await rateLimiter.limit(ctx, "observerCodeRedeem", {
        key: observerId,
        throws: true,
      });
      await rateLimiter.limit(ctx, "observerCodeGuess", {
        key: guessKey,
        throws: true,
      });

      const patientProfile = await ctx.db
        .query("profiles")
        .withIndex("byObserverCode", (q) => q.eq("observerCode", code))
        .first();
      // После списания лимитов не бросать: исключение откатывает записи
      // rate-limiter вместе с мутацией, и перебор кода перестаёт ограничиваться.
      if (!patientProfile) {
        return failureCharged(REDEEM_ERRORS.notFound, supportsPending);
      }

      const patientId = patientProfile.userId;
      // См. комментарий выше: возвращаем результат, а не бросаем.
      if (patientId === observerId) {
        return failureCharged(REDEEM_ERRORS.self, supportsPending);
      }

      const result = await requestObservation(ctx, {
        observerId,
        patientId,
        now: Date.now(),
      });
      // D-10: текст нейтральный, слово declined в ответе не используется.
      switch (result.kind) {
        case "created":
          return success(result.linkId, "pending", supportsPending);
        case "existing":
          return success(result.linkId, result.status, supportsPending);
        case "cooldown":
        case "cap":
          return failureCharged(REDEEM_ERRORS.notAccepted, supportsPending);
        case "forbidden":
          return failureCharged(REDEEM_ERRORS.notFound, supportsPending);
      }
    } catch (error) {
      logError("redeemCode error", error);
      throw error;
    }
  },
});

export default redeemCode;
