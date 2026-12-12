import type { QueryCtx } from "../../_generated/server";
import type { Id } from "../../_generated/dataModel";
import { resolveDoctorBadge } from "@/lib/observers/linkStatus";

/** a***@domain: наружу не уходит ни локальная часть, ни её длина. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at <= 0) return "***";
  return `${email[0]}***${email.slice(at)}`;
}

/** +7***1234: сохраняется ведущий + (если был) и последние 4 цифры. */
export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  const tail = digits.slice(-4);
  return `${phone.trim().startsWith("+") ? "+" : ""}***${tail}`;
}

/**
 * Отображаемое имя наблюдателя и пометка врача.
 * Пометка «Врач · Клиника» решается только здесь, на сервере; клиент лишь
 * отрисовывает. Наружу уходит только { clinic } для verified-врача.
 * maskContacts: для запроса, который видит пациент до подтверждения (WR-06),
 * email и телефон маскируются; имя отдаётся как есть.
 */
export async function resolveObserverSummary(
  ctx: QueryCtx,
  observerId: Id<"users">,
  options: { maskContacts?: boolean } = {}
): Promise<{ displayName: string; doctor: { clinic: string } | null } | null> {
  const observer = await ctx.db.get(observerId);
  if (!observer) return null;

  const mask = options.maskContacts === true;

  const doctorRow = await ctx.db
    .query("doctors")
    .withIndex("byUserId", (q) => q.eq("userId", observerId))
    .first();

  const doctor = resolveDoctorBadge(
    doctorRow ? { status: doctorRow.status, clinic: doctorRow.clinic } : null
  );
  // У web-врача (Фаза 80) строка users пуста: имя берём из doctors.fullName,
  // но только для verified, иначе pending/rejected-врач имя не раскрывает.
  const doctorName = doctor ? doctorRow?.fullName.trim() : undefined;

  const displayName =
    [
      observer.name,
      doctorName,
      observer.email && (mask ? maskEmail(observer.email) : observer.email),
      observer.phone && (mask ? maskPhone(observer.phone) : observer.phone),
    ].find((value): value is string => Boolean(value)) ?? "Гость";

  return { displayName, doctor };
}
