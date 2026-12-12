import { getAuthUserId } from "@convex-dev/auth/server";
import { QueryCtx, MutationCtx } from "../_generated/server";
import { Id } from "../_generated/dataModel";
import { isActiveLink } from "@/lib/observers/linkStatus";

/**
 * Единственный шлюз кросс-пользовательского чтения в проекте.
 *
 * Любая новая observer-функция, читающая данные ЧУЖОГО пользователя,
 * обязана начинаться с вызова этого helper'а — до первого
 * ctx.db.query/ctx.db.get по данным пациента. Функция выводит
 * observerId только из сессии (никогда не принимает его аргументом)
 * и бросает исключение вместо возврата boolean, чтобы вызывающий не
 * мог тихо проигнорировать результат проверки. Это единственная точка
 * ревью безопасности для BOLA/IDOR на этой поверхности.
 *
 * Доступ только при статусе active (LINK-01, Фаза 78): pending, declined,
 * revoked, expired дают Forbidden. collect, а не first — у пары могут быть
 * дубликаты, решает любая активная строка.
 *
 * Веб-шлюз врача (convex/doctor/gateway.ts, Фаза 80) использует то же ядро
 * через hasActiveObserverLink.
 */
export async function hasActiveObserverLink(
  ctx: QueryCtx | MutationCtx,
  observerId: Id<"users">,
  patientId: Id<"users">
): Promise<boolean> {
  const links = await ctx.db
    .query("observerLinks")
    .withIndex("byObserverAndPatient", (q) =>
      q.eq("observerId", observerId).eq("patientId", patientId)
    )
    .collect();
  return links.some(isActiveLink);
}

export async function assertObserverAccess(
  ctx: QueryCtx | MutationCtx,
  targetUserId: Id<"users">
): Promise<Id<"users">> {
  const observerId = await getAuthUserId(ctx);
  if (observerId === null) throw new Error("Unauthorized");

  if (!(await hasActiveObserverLink(ctx, observerId, targetUserId))) {
    throw new Error("Forbidden");
  }

  return observerId;
}
