import { v } from "convex/values";
import { internal } from "../../_generated/api";
import { verifiedDoctorMutation, writeAudit } from "../gateway";
import { rateLimiter } from "../../rateLimit";
import { normalizePhone } from "../../../lib/auth/normalizePhone";
import { maskPhoneForDoctor } from "../../../lib/auth/phoneMask";
import testingConfig from "../../../config/testingConfig";
import { phoneLimiterKey } from "../../connect/utils/codeHash";

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_PHONE_INPUT = 32;

// Путь А, шаг 1: врач вводит номер пациента, пациенту уходит код в WhatsApp.
// Лимиты (D-05): личные первыми, общий бюджет последним; сначала check всех
// без списаний, затем limit. После первого limit( нет throw (R9, T-78-19).
export default verifiedDoctorMutation({
  name: "doctor/connect/startPhone",
  args: { country: v.string(), phone: v.string() },
  handler: async (ctx, args) => {
    const phone =
      args.phone.length > MAX_PHONE_INPUT
        ? null
        : normalizePhone(args.country, args.phone);
    if (phone === null || phone === testingConfig.reviewerPhone) {
      return { ok: false as const, code: "invalid_phone" as const };
    }

    const rows = await ctx.db
      .query("phoneConnections")
      .withIndex("byDoctorUserIdAndPhone", (q) =>
        q.eq("doctorUserId", ctx.gate.userId).eq("phone", phone),
      )
      .take(20);
    if (rows.some((r) => r.status === "awaiting_install")) {
      return { ok: false as const, code: "already_pending" as const };
    }
    const existing = rows.find((r) => r.status === "awaiting_code") ?? null;
    const isNew = existing === null;

    const phoneKey = await phoneLimiterKey(phone);
    // Нет секрета: отказ значением до списания лимитов и до создания строки.
    if (phoneKey === null) {
      return { ok: false as const, code: "rate_limited" as const };
    }
    const steps: { name: "connectNewNumbers" | "connectPhoneSend" | "connectGlobal"; key?: string }[] = [];
    if (isNew) steps.push({ name: "connectNewNumbers", key: ctx.gate.userId });
    steps.push({ name: "connectPhoneSend", key: phoneKey });
    steps.push({ name: "connectGlobal" });

    for (const s of steps) {
      const res = await rateLimiter.check(
        ctx,
        s.name,
        s.key === undefined ? {} : { key: s.key },
      );
      if (!res.ok) return { ok: false as const, code: "rate_limited" as const };
    }
    for (const s of steps) {
      const res = await rateLimiter.limit(
        ctx,
        s.name,
        s.key === undefined ? {} : { key: s.key },
      );
      if (!res.ok) return { ok: false as const, code: "rate_limited" as const };
    }

    const now = Date.now();
    const phoneMasked = maskPhoneForDoctor(phone);
    let connectionId;
    const generation = (existing?.sendGeneration ?? 0) + 1;
    if (existing === null) {
      connectionId = await ctx.db.insert("phoneConnections", {
        doctorUserId: ctx.gate.userId,
        phone,
        phoneMasked,
        status: "awaiting_code",
        sendState: "sending",
        sendGeneration: generation,
        attempts: 0,
        createdAt: now,
        expiresAt: now + DAY_MS,
      });
    } else {
      connectionId = existing._id;
      await ctx.db.patch(existing._id, {
        sendState: "sending",
        sendGeneration: generation,
        sendError: undefined,
        codeHash: undefined,
        codeExpiresAt: undefined,
        attempts: 0,
        expiresAt: now + DAY_MS,
      });
    }

    await writeAudit(ctx, {
      event: "connect_code_requested",
      actorUserId: ctx.gate.userId,
      meta: { fn: "doctor/connect/startPhone" },
    });
    await ctx.scheduler.runAfter(0, internal.doctor.connect.sendCode.default, {
      connectionId,
      generation,
    });
    return { ok: true as const, connectionId, phoneMasked };
  },
});
