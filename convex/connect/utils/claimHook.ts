import type { MutationCtx } from "../../_generated/server";
import type { Id } from "../../_generated/dataModel";
import { internal } from "../../_generated/api";
import {
  isDoctorProvider,
  type CreateOrUpdateUserArgs,
} from "../../utils/authUserLinking";
import logError from "@/lib/utils/logError";

// Хук входа (D-07, D-13): после подтверждения номера кодом планирует
// сопоставление ожидающих подключений. Срабатывает только на шаге проверки
// кода (при отправке кода номер ещё не подтверждён).
// В колбэке входа только одно индексное чтение и scheduler; любое исключение
// гасится, чтобы не заблокировать вход (Pitfall 3). Номер в args расписания
// и в логи не попадает.
export async function scheduleConnectClaim(
  ctx: MutationCtx,
  args: CreateOrUpdateUserArgs,
  userId: Id<"users">,
): Promise<void> {
  try {
    if (args.type !== "verification") return;
    if (isDoctorProvider(args.provider.id)) return;
    if (args.profile.phoneVerified !== true) return;
    const phone = args.profile.phone;
    if (typeof phone !== "string") return;

    const row = await ctx.db
      .query("phoneConnections")
      .withIndex("byPhone", (q) => q.eq("phone", phone))
      .first();
    if (row === null) return;

    await ctx.scheduler.runAfter(0, internal.connect.claimByPhone.default, {
      userId,
    });
  } catch (error) {
    logError("scheduleConnectClaim error", error);
  }
}
