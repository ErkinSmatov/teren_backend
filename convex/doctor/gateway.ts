import { getAuthSessionId, getAuthUserId } from "@convex-dev/auth/server";
import { customCtx, customMutation, customQuery } from "convex-helpers/server/customFunctions";
import type { RegisteredMutation, RegisteredQuery } from "convex/server";
import type { Infer, ObjectType, PropertyValidators } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { mutation, query } from "../_generated/server";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { hasActiveObserverLink } from "../utils/observerAuth";
import { shouldLogAccess } from "@/lib/observers/accessLog";
import type { AccessSection } from "@/lib/observers/accessLog";
import type { auditEventValidator, auditMetaValidator } from "../tables/auditEvents";

/**
 * Единый серверный шлюз врача TerenDesk (Фаза 80, D-14).
 *
 * Все функции convex/doctor/** и convex/admin/** создаются только через
 * билдеры этого файла (проверяет scripts/checks/doctorGate.check.mjs).
 * Актор берётся только из сессии, никогда из args. Данные пациента читаются
 * только в мутациях через accessPatient (D-15). Отказ мутации возвращается как { ok: false, code } без throw,
 * чтобы запись аудита access_denied не откатывалась (Pitfall 1). Каждое обращение
проверяется; granted пишется не чаще 1 раза в 15 минут на тройку (82/D-02),
denied — всегда. В аудит и
 * журналы пишутся только id и коды, ни значений данных, ни args.
 */

export type DenyCode =
  | "unauthenticated"
  | "not_doctor_account"
  | "2fa_required"
  | "session_expired"
  | "no_doctor_profile"
  | "not_verified"
  | "no_clinic"
  | "forbidden_role"
  | "not_admin"
  | "no_active_link";
export type Denied = { ok: false; code: DenyCode };
export type Tier = "authed" | "doctor" | "verifiedDoctor" | "admin";
export type ClinicRole = "owner" | "doctor" | "admin";
export type GateCtx = {
  userId: Id<"users">;
  sessionId: Id<"authSessions">;
  doctor: Doc<"doctors"> | null;
  isPlatformAdmin: boolean;
};
type GateOpts = { roles?: ClinicRole[] };
type GateResult = { ok: true; gate: GateCtx } | (Denied & { actorUserId?: Id<"users"> });

async function resolveInner(
  ctx: QueryCtx | MutationCtx,
  tier: Tier,
  opts?: GateOpts
): Promise<GateResult> {
  const userId = await getAuthUserId(ctx);
  const sessionId = await getAuthSessionId(ctx);
  if (userId === null || sessionId === null) {
    return { ok: false, code: "unauthenticated" };
  }
  const now = Date.now();
  const session = await ctx.db.get(sessionId);
  if (session?.userId !== userId || session.expirationTime <= now) {
    return { ok: false, code: "unauthenticated" };
  }
  const deny = (code: DenyCode): GateResult => ({ ok: false, code, actorUserId: userId });

  // D-02: пациентский аккаунт приложения не проходит ни один уровень.
  const account = await ctx.db
    .query("authAccounts")
    .withIndex("userIdAndProvider", (q) =>
      q.eq("userId", userId).eq("provider", "doctor-password")
    )
    .first();
  if (account === null) return deny("not_doctor_account");

  const doctors = await ctx.db
    .query("doctors")
    .withIndex("byUserId", (q) => q.eq("userId", userId))
    .collect();
  const doctor = doctors.find((d) => d.origin === "web") ?? null;
  const adminRow = await ctx.db
    .query("platformAdmins")
    .withIndex("byUserId", (q) => q.eq("userId", userId))
    .first();
  const gate: GateCtx = {
    userId,
    sessionId,
    doctor,
    isPlatformAdmin: adminRow !== null,
  };
  if (tier === "authed") return { ok: true, gate };

  // D-07: TOTP пройден для этой сессии и не старше 12 часов.
  const ds = await ctx.db
    .query("doctorSessions")
    .withIndex("bySessionId", (q) => q.eq("sessionId", sessionId))
    .first();
  if (ds?.userId !== userId) return deny("2fa_required");
  if (ds.expiresAt <= now) return deny("session_expired");

  if (tier === "admin") {
    return gate.isPlatformAdmin ? { ok: true, gate } : deny("not_admin");
  }
  if (doctor === null) return deny("no_doctor_profile");
  if (tier === "doctor") return { ok: true, gate };

  if (doctor.status !== "verified") return deny("not_verified");
  if (!doctor.clinicId || !doctor.clinicRole) return deny("no_clinic");
  if (opts?.roles && !opts.roles.includes(doctor.clinicRole)) {
    return deny("forbidden_role");
  }
  return { ok: true, gate };
}

export async function resolveGate(
  ctx: QueryCtx | MutationCtx,
  tier: Tier,
  opts?: { roles?: ClinicRole[] }
): Promise<{ ok: true; gate: GateCtx } | Denied> {
  const r = await resolveInner(ctx, tier, opts);
  return r.ok ? r : { ok: false, code: r.code };
}

export async function writeAudit(
  ctx: MutationCtx,
  e: {
    event: Infer<typeof auditEventValidator>;
    actorUserId?: Id<"users">;
    targetUserId?: Id<"users">;
    meta?: Infer<typeof auditMetaValidator>;
  }
): Promise<void> {
  await ctx.db.insert("auditEvents", { ...e, at: Date.now() });
}

export async function runGatedMutation<R>(
  ctx: MutationCtx,
  tier: Tier,
  name: string,
  handler: (gate: GateCtx) => Promise<R>,
  opts?: { roles?: ClinicRole[] }
): Promise<R | Denied> {
  const r = await resolveInner(ctx, tier, opts);
  if (!r.ok) {
    await writeAudit(ctx, {
      event: "access_denied",
      actorUserId: r.actorUserId,
      meta: { code: r.code, fn: name },
    });
    // Без throw: иначе запись аудита откатится вместе с мутацией.
    return { ok: false, code: r.code };
  }
  return await handler(r.gate);
}

export async function accessPatient(
  ctx: MutationCtx,
  gate: GateCtx,
  patientId: Id<"users">,
  section: AccessSection | readonly AccessSection[]
): Promise<{ ok: true } | Denied> {
  const sections = [...new Set(typeof section === "string" ? [section] : section)];
  // Проверка связи на каждый вызов; дедуп касается только записи журнала.
  const granted = await hasActiveObserverLink(ctx, gate.userId, patientId);
  const now = Date.now();
  if (!granted) {
    await ctx.db.insert("accessLogs", {
      observerId: gate.userId,
      patientId,
      section: sections[0],
      accessedAt: now,
      channel: "web",
      outcome: "denied",
    });
    return { ok: false, code: "no_active_link" };
  }
  for (const sec of sections) {
    const last = await ctx.db
      .query("accessLogs")
      .withIndex("byObserverIdAndPatientIdAndSectionAndAccessedAt", (q) =>
        q.eq("observerId", gate.userId).eq("patientId", patientId).eq("section", sec)
      )
      .order("desc")
      .filter((q) => q.neq(q.field("outcome"), "denied"))
      .first();
    if (shouldLogAccess(last?.accessedAt, now)) {
      await ctx.db.insert("accessLogs", {
        observerId: gate.userId,
        patientId,
        section: sec,
        accessedAt: now,
        channel: "web",
        outcome: "granted",
      });
    }
  }
  return { ok: true };
}

/** Событие «врач открыл список пациентов»: не чаще 1 раза в 15 минут, без id пациентов (82/D-03). */
export async function recordPatientListView(
  ctx: MutationCtx,
  gate: GateCtx,
  rows: number
): Promise<void> {
  const last = await ctx.db
    .query("auditEvents")
    .withIndex("byActorUserIdAndEventAndAt", (q) =>
      q.eq("actorUserId", gate.userId).eq("event", "patient_list_viewed")
    )
    .order("desc")
    .first();
  if (!shouldLogAccess(last?.at, Date.now())) return;
  await writeAudit(ctx, {
    event: "patient_list_viewed",
    actorUserId: gate.userId,
    meta: { fn: "doctor/patients/list", rows },
  });
}

// Базовые билдеры convex-helpers: единственное место, где query и mutation
// из _generated/server используются в convex/doctor/** и convex/admin/**.
// Отказ возвращается самим тонким билдером (customCtx не умеет вернуть Denied).
const baseQuery = customQuery(query, customCtx(() => ({})));
const baseMutation = customMutation(mutation, customCtx(() => ({})));

type GatedQueryCtx = QueryCtx & { gate: GateCtx };
type GatedMutationCtx = MutationCtx & { gate: GateCtx };

function queryBuilder(tier: Tier) {
  return <Args extends PropertyValidators, R>(def: {
    name: string;
    args: Args;
    handler: (ctx: GatedQueryCtx, args: ObjectType<Args>) => Promise<R>;
  }): RegisteredQuery<"public", ObjectType<Args>, Promise<R | Denied>> =>
    baseQuery({
      args: def.args,
      handler: async (ctx: QueryCtx, args: ObjectType<Args>): Promise<R | Denied> => {
        const r = await resolveGate(ctx, tier);
        if (!r.ok) return r;
        return await def.handler({ ...ctx, gate: r.gate }, args);
      },
    } as never) as unknown as RegisteredQuery<"public", ObjectType<Args>, Promise<R | Denied>>;
}

function mutationBuilder(tier: Tier) {
  return <Args extends PropertyValidators, R>(def: {
    name: string;
    args: Args;
    roles?: ClinicRole[];
    handler: (ctx: GatedMutationCtx, args: ObjectType<Args>) => Promise<R>;
  }): RegisteredMutation<"public", ObjectType<Args>, Promise<R | Denied>> =>
    baseMutation({
      args: def.args,
      handler: async (ctx: MutationCtx, args: ObjectType<Args>): Promise<R | Denied> =>
        await runGatedMutation(
          ctx,
          tier,
          def.name,
          (gate) => def.handler({ ...ctx, gate }, args),
          { roles: def.roles }
        ),
    } as never) as unknown as RegisteredMutation<"public", ObjectType<Args>, Promise<R | Denied>>;
}

export const authedQuery = queryBuilder("authed");
export const authedMutation = mutationBuilder("authed");
export const doctorQuery = queryBuilder("doctor");
export const doctorMutation = mutationBuilder("doctor");
export const verifiedDoctorMutation = mutationBuilder("verifiedDoctor");
export const adminQuery = queryBuilder("admin");
export const adminMutation = mutationBuilder("admin");
