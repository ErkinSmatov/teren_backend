import { v } from "convex/values";
import { rateLimiter } from "../../rateLimit";
import { requestObservation } from "../../observers/utils/requestObservation";
import { observerGuessKey } from "../../connect/utils/connectHmac";
import { verifiedDoctorMutation, writeAudit } from "../gateway";

const CODE_FORMAT = /^\d{5}$/;

// Путь Б (D-09): врач вводит 5-значный код пациента из приложения. Создаётся
// только pending, согласие даёт пациент. Лимиты общие с приложением (T-78-19)
// и списываются без throws: исключение после списания откатило бы счётчики.
// Открытый код в аудит и логи не попадает.
export default verifiedDoctorMutation({
  name: "doctor/connect/redeemPatientCode",
  args: { code: v.string() },
  handler: async (ctx, args) => {
    const code = args.code;
    // Формат до лимитов: ничего не списывается, ответ неотличим от «нет кода».
    if (!CODE_FORMAT.test(code)) {
      return { ok: false as const, code: "not_found" as const };
    }

    const doctorId = ctx.gate.userId;
    // Ключ без открытого кода (HMAC, 81-21), общий с observers/redeemCode.
    // Без секрета отказ до списания лимитов, без throw (R9).
    const guessKey = await observerGuessKey(doctorId, code);
    if (guessKey === null) {
      return { ok: false as const, code: "rate_limited" as const };
    }
    const limits = [
      await rateLimiter.limit(ctx, "observerCodeGlobal"),
      await rateLimiter.limit(ctx, "observerCodeRedeem", { key: doctorId }),
      await rateLimiter.limit(ctx, "observerCodeGuess", {
        key: guessKey,
      }),
    ];
    if (limits.some((r) => !r.ok)) {
      return { ok: false as const, code: "rate_limited" as const };
    }

    const profile = await ctx.db
      .query("profiles")
      .withIndex("byObserverCode", (q) => q.eq("observerCode", code))
      .first();
    if (!profile || profile.userId === doctorId) {
      return { ok: false as const, code: "not_found" as const };
    }

    const result = await requestObservation(ctx, {
      observerId: doctorId,
      patientId: profile.userId,
      now: Date.now(),
    });
    switch (result.kind) {
      case "created":
        await writeAudit(ctx, {
          event: "connect_link_created",
          actorUserId: doctorId,
          targetUserId: profile.userId,
          meta: { fn: "doctor/connect/redeemPatientCode" },
        });
        return { ok: true as const, status: "pending" as const };
      case "existing":
        return { ok: true as const, status: result.status };
      case "cooldown":
      case "cap":
        return { ok: false as const, code: "not_accepted" as const };
      case "forbidden":
        return { ok: false as const, code: "not_found" as const };
    }
  },
});
