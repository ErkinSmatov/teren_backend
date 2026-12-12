import { Id } from "../_generated/dataModel";
import { MutationCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import { isValidDateKey, localDateKey } from "@/lib/aggregates/dayKey";
import { resolveUserTimezone } from "./resolveUserTimezone";

// D-10: «секунды» — пересчёт через 5 с после записи.
export const AGGREGATE_RECALC_DELAY_MS = 5_000;
// Строка очереди старше 10 минут считается зависшей и не блокирует пересчёт.
export const RECALC_QUEUE_STALE_MS = 10 * 60_000;

// Дебаунс «первая запись ставит, остальные склеиваются» (не
// cancel-and-reschedule): корректно, потому что recalcDay читает свежие данные
// из источников. Планирование атомарно с мутацией-писателем.
export async function scheduleDayRecalc(
  ctx: MutationCtx,
  userId: Id<"users">,
  date: string
): Promise<void> {
  if (!isValidDateKey(date)) return;

  const now = Date.now();
  const queued = await ctx.db
    .query("aggregateRecalcQueue")
    .withIndex("byUserIdAndDate", (q) => q.eq("userId", userId).eq("date", date))
    .first();

  if (queued) {
    if (now - queued.scheduledAt < RECALC_QUEUE_STALE_MS) return;
    await ctx.db.patch(queued._id, { scheduledAt: now });
  } else {
    await ctx.db.insert("aggregateRecalcQueue", {
      userId,
      date,
      scheduledAt: now,
    });
  }

  await ctx.scheduler.runAfter(
    AGGREGATE_RECALC_DELAY_MS,
    internal.aggregates.recalcDay.default,
    { userId, date }
  );
}

// Лимит Convex — 1000 запланированных задач на мутацию: вызывающие не должны
// передавать времена, покрывающие больше ~900 различных дней.
export async function scheduleRecalcForTimes(
  ctx: MutationCtx,
  userId: Id<"users">,
  times: number[]
): Promise<void> {
  if (times.length === 0) return;
  const offset = await resolveUserTimezone(ctx, userId);
  const dates = new Set<string>();
  for (const time of times) {
    if (Number.isFinite(time)) dates.add(localDateKey(time, offset));
  }
  for (const date of dates) {
    await scheduleDayRecalc(ctx, userId, date);
  }
}
