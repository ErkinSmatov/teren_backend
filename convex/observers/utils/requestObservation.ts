import type { MutationCtx } from "../../_generated/server";
import { internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import {
  isPendingExpired,
  normalizeLinkStatus,
  pickEffectiveLink,
  resolveDoctorBadge,
  resolveTransition,
  shouldNotifyRequest,
} from "@/lib/observers/linkStatus";
import { PUSH_CATALOG } from "@/lib/notifications/pushCatalog";
import { isQuietHours } from "@/lib/notifications/pushRules";
import { pickLatestTokenRows } from "@/lib/notifications/tokenDedupe";
import { loadPairLinks } from "./pairLinks";

// Общее ядро создания запроса наблюдения (Фаза 81): redeemCode, путь Б,
// подтверждение номера и сопоставление при входе идут через одни правила
// linkStatus, потолок pending и дедуп push. Ядро вызывается ПОСЛЕ списания
// лимитов, поэтому оно не бросает исключений и ничего не перехватывает:
// результат возвращается значением. Связь active ядро не создаёт никогда,
// согласие даёт только пациент.

// Потолок pending-запросов к одному пациенту (WR-07): не даёт множеству
// аккаунтов засыпать одного пациента запросами и пушами.
export const MAX_PENDING_PER_PATIENT = 20;

export type RequestObservationResult =
  | { kind: "created"; linkId: Id<"observerLinks"> }
  | {
      kind: "existing";
      linkId: Id<"observerLinks">;
      status: "pending" | "active";
    }
  | { kind: "cooldown" }
  | { kind: "cap" }
  | { kind: "forbidden" };

export async function notifyPatient(
  ctx: MutationCtx,
  args: {
    observerId: Id<"users">;
    patientId: Id<"users">;
    linkId: Id<"observerLinks">;
    lastNotifiedAt: number | undefined;
    now: number;
  }
): Promise<void> {
  const { observerId, patientId, linkId, lastNotifiedAt, now } = args;
  if (!shouldNotifyRequest(lastNotifiedAt, now)) return;
  const tokenRows = await ctx.db
    .query("pushTokens")
    .withIndex("byUserId", (q) => q.eq("userId", patientId))
    .collect();
  // D-13: для verified-врача отдельный текст OBS-02, для остальных OBS-01.
  const doctorRow = await ctx.db
    .query("doctors")
    .withIndex("byUserId", (q) => q.eq("userId", observerId))
    .first();
  const isDoctor =
    resolveDoctorBadge(
      doctorRow ? { status: doctorRow.status, clinic: doctorRow.clinic } : null
    ) !== null;
  const entry = PUSH_CATALOG[isDoctor ? "OBS-02" : "OBS-01"];
  const messages = pickLatestTokenRows(tokenRows)
    .keep.filter((token) => !isQuietHours(now, token.timezoneOffsetMinutes))
    .map((token) => ({
      expoPushToken: token.expoPushToken,
      title: entry.title,
      body: entry.texts[0],
      data: { url: entry.url },
    }));
  if (messages.length === 0) return;
  await ctx.scheduler.runAfter(
    0,
    internal.notifications.sendPushNotification.default,
    { messages }
  );
  await ctx.db.patch(linkId, { lastNotifiedAt: now });
}

export async function requestObservation(
  ctx: MutationCtx,
  args: { observerId: Id<"users">; patientId: Id<"users">; now: number }
): Promise<RequestObservationResult> {
  const { observerId, patientId, now } = args;
  if (observerId === patientId) return { kind: "forbidden" };

  const pairLinks = await loadPairLinks(ctx, observerId, patientId);
  const effective = pickEffectiveLink(pairLinks);
  let current = effective ? normalizeLinkStatus(effective.status) : null;
  // D-08: pending старше 14 дней до срабатывания cron считается expired,
  // иначе наблюдатель получил бы noop на мёртвый запрос.
  if (
    effective &&
    current === "pending" &&
    isPendingExpired(effective.requestedAt ?? effective._creationTime, now)
  ) {
    current = "expired";
  }
  const result = resolveTransition({
    current,
    action: "request",
    actor: "observer",
    now,
    respondedAt: effective?.respondedAt,
  });

  if (result.kind === "cooldown") return { kind: "cooldown" };
  if (result.kind === "forbidden") return { kind: "forbidden" };
  // Идемпотентно (pending или active): повторный push только по WR-07.
  if (result.kind === "noop") {
    if (!effective || current === null) return { kind: "forbidden" };
    if (current !== "pending" && current !== "active") {
      return { kind: "forbidden" };
    }
    // WR-07: если push не ушёл (тихие часы, lastNotifiedAt не выставлен),
    // повторный запрос даёт ещё одну попытку отправки.
    if (current === "pending" && effective.lastNotifiedAt === undefined) {
      await notifyPatient(ctx, {
        observerId,
        patientId,
        linkId: effective._id,
        lastNotifiedAt: undefined,
        now,
      });
    }
    return { kind: "existing", linkId: effective._id, status: current };
  }

  // Потолок pending на пациента: новый запрос сверх лимита отклоняется.
  const patientLinks = await ctx.db
    .query("observerLinks")
    .withIndex("byPatientId", (q) => q.eq("patientId", patientId))
    .collect();
  const pendingCount = patientLinks.filter(
    (link) =>
      normalizeLinkStatus(link.status) === "pending" &&
      !isPendingExpired(link.requestedAt ?? link._creationTime, now)
  ).length;
  if (pendingCount >= MAX_PENDING_PER_PATIENT) return { kind: "cap" };

  let linkId: Id<"observerLinks">;
  if (!effective) {
    linkId = await ctx.db.insert("observerLinks", {
      observerId,
      patientId,
      status: "pending",
      requestedAt: now,
    });
  } else {
    // Повторный запрос после revoked разрешён сразу (допущение A4).
    // Только эффективная строка: остальные строки пары (дубликаты) не
    // трогаем, чтобы не стереть respondedAt/endedBy.
    await ctx.db.patch(effective._id, {
      status: "pending",
      requestedAt: now,
      respondedAt: undefined,
      confirmedAt: undefined,
      endedBy: undefined,
    });
    linkId = effective._id;
  }

  // D-01, D-02: push не чаще раза в 24 часа на пару и не в тихие часы.
  await notifyPatient(ctx, {
    observerId,
    patientId,
    linkId,
    lastNotifiedAt: effective?.lastNotifiedAt,
    now,
  });

  return { kind: "created", linkId };
}
