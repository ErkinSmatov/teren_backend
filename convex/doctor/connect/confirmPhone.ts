import { v } from "convex/values";
import { verifiedDoctorMutation, writeAudit } from "../gateway";
import { rateLimiter } from "../../rateLimit";
import { hashConnectCode, safeEqual } from "../../connect/utils/codeHash";
import { findPatientByPhone } from "../../connect/utils/findPatientByPhone";
import { convertConnection } from "../../connect/utils/convertConnection";

const MAX_ATTEMPTS = 5;
const AWAITING_INSTALL_MS = 30 * 24 * 60 * 60 * 1000;
const CODE_FORMAT = /^\d{6}$/;

// Путь А, шаг 2: врач вводит код, продиктованный пациентом. Код проверяется
// локально по хешу (R-1). Неверный ввод фиксируется и возвращается значением,
// без исключений: throw откатил бы attempts и списание лимита (T-78-19, R9).
export default verifiedDoctorMutation({
  name: "doctor/connect/confirmPhone",
  args: { connectionId: v.id("phoneConnections"), code: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.connectionId);
    const own =
      row !== null &&
      row.doctorUserId === ctx.gate.userId &&
      row.status === "awaiting_code"
        ? row
        : null;

    // (1) Формат: без записи и без списания лимита.
    if (!CODE_FORMAT.test(args.code)) {
      return {
        ok: false as const,
        code: "invalid_code" as const,
        attemptsLeft: own ? Math.max(0, MAX_ATTEMPTS - own.attempts) : MAX_ATTEMPTS,
      };
    }

    // (2) BOLA: чужая и уже подтверждённая строка неотличимы от отсутствующей.
    if (own === null) {
      return { ok: false as const, code: "not_found" as const };
    }

    // WR-08: код ещё не выдан или отправка идёт; попытку и лимит не тратим.
    if (own.sendState === "sending") {
      return { ok: false as const, code: "code_sending" as const };
    }

    // (3) Лимит ввода кодов на врача; дальше throw нет.
    const limit = await rateLimiter.limit(ctx, "connectCodeAttempt", {
      key: ctx.gate.userId,
    });
    if (!limit.ok) {
      return { ok: false as const, code: "rate_limited" as const };
    }

    const now = Date.now();

    // (4) Код отсутствует (не доставлен, заблокирован) или истёк.
    if (own.codeHash === undefined || own.codeExpiresAt === undefined || own.codeExpiresAt <= now) {
      return { ok: false as const, code: "code_expired" as const };
    }
    if (own.attempts >= MAX_ATTEMPTS) {
      await ctx.db.patch(own._id, { codeHash: undefined });
      return { ok: false as const, code: "too_many_attempts" as const };
    }

    // (5) Сверка хеша.
    const candidate = await hashConnectCode(own._id, args.code);
    // Нет секрета: значением, без throw и без изменения attempts (R9).
    if (candidate === null) {
      return { ok: false as const, code: "code_expired" as const };
    }
    if (!safeEqual(candidate, own.codeHash)) {
      const attempts = own.attempts + 1;
      if (attempts >= MAX_ATTEMPTS) {
        await ctx.db.patch(own._id, { attempts, codeHash: undefined });
        return { ok: false as const, code: "too_many_attempts" as const };
      }
      await ctx.db.patch(own._id, { attempts });
      return {
        ok: false as const,
        code: "invalid_code" as const,
        attemptsLeft: MAX_ATTEMPTS - attempts,
      };
    }

    // (6) Код верный: номер подтверждён.
    await ctx.db.patch(own._id, {
      codeHash: undefined,
      codeExpiresAt: undefined,
      confirmedAt: now,
    });
    await writeAudit(ctx, {
      event: "connect_phone_confirmed",
      actorUserId: ctx.gate.userId,
      meta: { fn: "doctor/connect/confirmPhone" },
    });

    const phone = own.phone;
    const patientId =
      phone === undefined
        ? null
        : await findPatientByPhone(ctx, phone, { excludeUserId: ctx.gate.userId });

    if (patientId !== null) {
      const fresh = await ctx.db.get(own._id);
      if (fresh !== null) {
        const status = await convertConnection(ctx, fresh, patientId, now);
        return { ok: true as const, status };
      }
    }

    await ctx.db.patch(own._id, {
      status: "awaiting_install",
      expiresAt: now + AWAITING_INSTALL_MS,
    });
    return { ok: true as const, status: "awaiting_install" as const };
  },
});
