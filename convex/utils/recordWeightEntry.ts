import { Id } from "../_generated/dataModel";
import { MutationCtx } from "../_generated/server";
import { isWeightValid } from "@/lib/weights/weightEntryRules";
import { scheduleRecalcForTimes } from "../aggregates/scheduleDayRecalc";

// D-01: каждое взвешивание — отдельная запись истории; profiles.data.weight
// остаётся кэшем последнего значения и обновляется той же мутацией-вызывателем.
// Время записи передаёт сервер (Date.now()), клиентским часам не доверяем.
export async function recordWeightEntry(
  ctx: MutationCtx,
  userId: Id<"users">,
  weightKg: number,
  recordedAt: number
): Promise<void> {
  if (!isWeightValid(weightKg)) throw new Error("Invalid weight");

  await ctx.db.insert("weightEntries", { userId, weight: weightKg, recordedAt });
  // D-10: запись веса ставит пересчёт агрегата своего дня.
  await scheduleRecalcForTimes(ctx, userId, [recordedAt]);
}
