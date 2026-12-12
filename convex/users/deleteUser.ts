import type { Doc, Id, TableNames } from "../_generated/dataModel";
import { internal } from "../_generated/api";
import { mutation, type MutationCtx } from "../_generated/server";
import { requireUserId } from "../meals/ownMeal";
import { PURGE_BATCH, purgeBatch, type PurgeTarget } from "./purgeUserRows";
import logError from "@/lib/utils/logError";

/** Удаляет строки по одной (в Convex нет пакетного удаления). */
async function deleteRows(ctx: MutationCtx, rows: { _id: Id<TableNames> }[]) {
  for (const row of rows) await ctx.db.delete(row._id);
}

/**
 * Файлы хранилища удаляются один раз: одно фото бывает и у блюда,
 * и у избранного. Ошибка удаления файла не останавливает удаление аккаунта.
 */
function storageCleaner(ctx: MutationCtx) {
  const done = new Set<Id<"_storage">>();
  return async (storageId: Id<"_storage"> | undefined) => {
    if (storageId === undefined || done.has(storageId)) return;
    done.add(storageId);
    try {
      await ctx.storage.delete(storageId);
    } catch (error) {
      logError("deleteUser: не удалось удалить файл", error);
    }
  };
}

/** Блюда с ингредиентами и избранное, вместе с фото. */
async function deleteFoodLog(ctx: MutationCtx, userId: Id<"users">) {
  const deleteFile = storageCleaner(ctx);

  const meals = await ctx.db
    .query("meals")
    .withIndex("byUserId", (q) => q.eq("userId", userId))
    .collect();
  for (const meal of meals) {
    const items = await ctx.db
      .query("mealItems")
      .withIndex("byMealId", (q) => q.eq("mealId", meal._id))
      .collect();
    await deleteRows(ctx, items);
    await deleteFile(meal.photoStorageId);
    await ctx.db.delete(meal._id);
  }

  const favorites = await ctx.db
    .query("favoriteMeals")
    .withIndex("byUserId", (q) => q.eq("userId", userId))
    .collect();
  for (const favorite of favorites) {
    await deleteFile(favorite.photoStorageId);
    await ctx.db.delete(favorite._id);
  }
}

/** Данные здоровья: глюкоза, давление, шаги. */
async function deleteHealthData(ctx: MutationCtx, userId: Id<"users">) {
  await deleteRows(
    ctx,
    await ctx.db
      .query("glucoseReadings")
      .withIndex("byUserId", (q) => q.eq("userId", userId))
      .collect(),
  );
  await deleteRows(
    ctx,
    await ctx.db
      .query("bloodPressureReadings")
      .withIndex("byUserId", (q) => q.eq("userId", userId))
      .collect(),
  );
  await deleteRows(
    ctx,
    await ctx.db
      .query("movementData")
      .withIndex("byUserIdAndDate", (q) => q.eq("userId", userId))
      .collect(),
  );
}

/** Сессии и привязанные способы входа Convex Auth. */
async function deleteAuthRecords(ctx: MutationCtx, userId: Id<"users">) {
  await deleteRows(
    ctx,
    await ctx.db
      .query("authSessions")
      .withIndex("userId", (q) => q.eq("userId", userId))
      .collect(),
  );
  await deleteRows(
    ctx,
    await ctx.db
      .query("authAccounts")
      .withIndex("userIdAndProvider", (q) => q.eq("userId", userId))
      .collect(),
  );
}

/** Связи наблюдения и ожидающие подключения по телефону. */
async function deleteConnections(
  ctx: MutationCtx,
  userId: Id<"users">,
  user: Doc<"users"> | null,
) {
  const observedLinks = await ctx.db
    .query("observerLinks")
    .withIndex("byObserverId", (q) => q.eq("observerId", userId))
    .collect();
  const observingLinks = await ctx.db
    .query("observerLinks")
    .withIndex("byPatientId", (q) => q.eq("patientId", userId))
    .collect();

  // Фаза 81, WR-05 (D-08): ожидающие подключения хранят полный номер
  // третьего лица; чистим их вместе с аккаунтом. Номер не логируем.
  const deleted = new Set<Id<"phoneConnections">>();
  const deleteConnections = async (rows: Doc<"phoneConnections">[]) => {
    for (const row of rows) {
      if (deleted.has(row._id)) continue;
      deleted.add(row._id);
      await ctx.db.delete(row._id);
    }
  };
  // (а) пользователь как врач: все его строки.
  await deleteConnections(
    await ctx.db
      .query("phoneConnections")
      .withIndex("byDoctorUserId", (q) => q.eq("doctorUserId", userId))
      .collect(),
  );
  // (б) строки, привязанные к связям пользователя (пациент и наблюдатель).
  for (const link of [...observingLinks, ...observedLinks]) {
    await deleteConnections(
      await ctx.db
        .query("phoneConnections")
        .withIndex("byLinkId", (q) => q.eq("linkId", link._id))
        .collect(),
    );
  }
  // (в) строки других врачей на подтверждённый номер владельца.
  const phone = user?.phone;
  if (phone !== undefined && user?.phoneVerificationTime !== undefined) {
    await deleteConnections(
      await ctx.db
        .query("phoneConnections")
        .withIndex("byPhone", (q) => q.eq("phone", phone))
        .collect(),
    );
  }

  await deleteRows(ctx, [...observedLinks, ...observingLinks]);
}

/** Пуш-токены и роли врача/админа. */
async function deleteRolesAndDevices(ctx: MutationCtx, userId: Id<"users">) {
  // Фаза 80: 2FA-секрет, 2FA-сессии и роль платформенного админа.
  // auditEvents НЕ удаляем: журнал безопасности хранит только id и типы
  // событий, без персональных данных, и нужен для расследований.
  for (const table of [
    "pushTokens",
    "doctors",
    "doctorTotp",
    "doctorSessions",
    "platformAdmins",
  ] as const) {
    await deleteRows(
      ctx,
      await ctx.db
        .query(table)
        .withIndex("byUserId", (q) => q.eq("userId", userId))
        .collect(),
    );
  }
}

/** Удаление аккаунта по запросу пользователя: все его данные и он сам. */
const deleteUser = mutation({
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    // Номер нужен до удаления: сам документ удаляется в самом конце.
    const user = await ctx.db.get(userId);

    await deleteRows(
      ctx,
      await ctx.db
        .query("profiles")
        .withIndex("byUserId", (q) => q.eq("userId", userId))
        .collect(),
    );
    await deleteFoodLog(ctx, userId);
    await deleteHealthData(ctx, userId);
    await deleteAuthRecords(ctx, userId);
    await deleteConnections(ctx, userId, user);
    await deleteRolesAndDevices(ctx, userId);

    // D-09: журнал доступа удаляется вместе с аккаунтом и пациента, и
    // наблюдателя; отложенные recalcDay для удалённого пользователя сами
    // подчищают свои строки (план 03). accessLogs чистятся по индексам
    // byObserverId и byPatientIdAndAccessedAt, плюс weightEntries,
    // dailyAggregates, aggregateRecalcQueue. Остаток сверх лимита транзакции
    // (Pitfall 6) дочищает purgeUserRows.
    const purgeTargets: PurgeTarget[] = [
      "accessLogsAsObserver",
      "accessLogsAsPatient",
      // Заметки врачей о пациенте уходят с его аккаунтом. Заметки, где
      // удаляемый пользователь автор, остаются (история пациента в клинике;
      // автор показывается как бывший сотрудник). Решение по умолчанию, A7.
      "doctorNotesAsPatient",
      "weightEntries",
      "dailyAggregates",
      "aggregateRecalcQueue",
    ];
    for (const target of purgeTargets) {
      const deleted = await purgeBatch(ctx, userId, target);
      if (deleted === PURGE_BATCH) {
        await ctx.scheduler.runAfter(0, internal.users.purgeUserRows.default, {
          userId,
          target,
        });
      }
    }

    await ctx.db.delete(userId);
  },
});

export default deleteUser;
