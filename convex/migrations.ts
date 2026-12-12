import { Migrations } from "@convex-dev/migrations";
import { components } from "./_generated/api";
import type { DataModel } from "./_generated/dataModel";
import { getMealTime } from "../lib/meals/getMealTime";
import { getBloodPressureTime } from "../lib/health/getBloodPressureTime";
import {
  scheduleDayRecalc,
  scheduleRecalcForTimes,
} from "./aggregates/scheduleDayRecalc";

/**
 * Миграции данных. Запуск одной:
 *   npx convex run migrations:run '{"fn": "migrations:<имя>"}'
 * Статус:
 *   npx convex run --component migrations lib:getStatus --watch
 */
export const migrations = new Migrations<DataModel>(components.migrations);
export const run = migrations.runner();

// Фаза 71, D-10: бэкфилл eatenAt до переключения чтений. Идемпотентна —
// строки с уже заполненным eatenAt пропускаются.
export const backfillMealEatenAt = migrations.define({
  table: "meals",
  migrateOne: (_ctx, meal) => {
    if (meal.eatenAt === undefined) return { eatenAt: meal._creationTime };
  },
});

// Фаза 78, D-13: все связи, созданные до подтверждаемого наблюдения, становятся
// active; идемпотентна — строки со статусом пропускаются.
export const backfillObserverLinkStatus = migrations.define({
  table: "observerLinks",
  migrateOne: (_ctx, link) => {
    // status стал обязательным (шаг 2 схемы), но миграция остаётся как история
    // и защита при повторном запуске на данных без статуса.
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    if (link.status === undefined) {
      return {
        status: "active" as const,
        confirmedAt: link._creationTime,
        requestedAt: link._creationTime,
      };
    }
  },
});

// Фаза 79, D-05: старые показания давления получают recordedAt = _creationTime.
// Идемпотентна — строки с заполненным recordedAt пропускаются.
export const backfillBloodPressureRecordedAt = migrations.define({
  table: "bloodPressureReadings",
  migrateOne: (_ctx, r) => {
    // поле обязательное (шаг 2), миграция остаётся как история и защита при повторном запуске
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    if (r.recordedAt === undefined) return { recordedAt: r._creationTime };
  },
});

// Фаза 79, D-02: у каждого профиля с весом появляется стартовая запись истории.
// Идемпотентна — профили, у которых уже есть записи веса, пропускаются.
// Пересчёт не ставится: его делает backfillAggregatesFromWeights.
export const backfillWeightEntries = migrations.define({
  table: "profiles",
  migrateOne: async (ctx, profile) => {
    if (!profile.data) return;
    const existing = await ctx.db
      .query("weightEntries")
      .withIndex("byUserIdAndRecordedAt", (q) => q.eq("userId", profile.userId))
      .first();
    if (existing) return;
    await ctx.db.insert("weightEntries", {
      userId: profile.userId,
      weight: profile.data.weight,
      recordedAt: profile.weightUpdatedAt ?? profile._creationTime,
    });
  },
});

// Фаза 79, D-10: построение дневных агрегатов по всей истории. Запускать строго
// после бэкфилла давления и веса (Pitfall 2). Дедуп очереди защищает от
// дублей; batchSize 100 держит число задач на батч в лимите 1000.
export const backfillAggregatesFromMeals = migrations.define({
  table: "meals",
  batchSize: 100,
  migrateOne: async (ctx, meal) => {
    await scheduleRecalcForTimes(ctx, meal.userId, [getMealTime(meal)]);
  },
});

export const backfillAggregatesFromGlucose = migrations.define({
  table: "glucoseReadings",
  batchSize: 100,
  migrateOne: async (ctx, r) => {
    await scheduleRecalcForTimes(ctx, r.userId, [r.recordedAt]);
  },
});

export const backfillAggregatesFromBloodPressure = migrations.define({
  table: "bloodPressureReadings",
  batchSize: 100,
  migrateOne: async (ctx, r) => {
    await scheduleRecalcForTimes(ctx, r.userId, [getBloodPressureTime(r)]);
  },
});

export const backfillAggregatesFromMovement = migrations.define({
  table: "movementData",
  batchSize: 100,
  migrateOne: async (ctx, d) => {
    await scheduleDayRecalc(ctx, d.userId, d.date);
  },
});

export const backfillAggregatesFromWeights = migrations.define({
  table: "weightEntries",
  batchSize: 100,
  migrateOne: async (ctx, e) => {
    await scheduleRecalcForTimes(ctx, e.userId, [e.recordedAt]);
  },
});

// Бэкфилл eatenAt:
// 1. npx convex run migrations:run '{"fn": "migrations:backfillMealEatenAt", "dryRun": true}'
// 2. npx convex run migrations:run '{"fn": "migrations:backfillMealEatenAt"}'
// 3. npx convex run --component migrations lib:getStatus
// Для prod — те же команды с флагом --prod.
//
// Бэкфилл статуса observerLinks:
// 1. npx convex run migrations:run '{"fn": "migrations:backfillObserverLinkStatus", "dryRun": true}'
// 2. npx convex run migrations:run '{"fn": "migrations:backfillObserverLinkStatus"}'
// 3. npx convex run --component migrations lib:getStatus
// Для prod — те же команды с флагом --prod. После завершения на всех
// деплойментах — план 11 (обязательный status).
//
// Фаза 79 (порядок обязателен, Pitfall 2: агрегаты строго после давления и веса):
// 1. backfillBloodPressureRecordedAt: dryRun, затем запуск, затем
//    npx convex run bloodPressure/countWithoutRecordedAt '{}' (далее с
//    {"cursor": "<continueCursor>"}) до isDone; missing суммарно должно быть 0.
// 2. backfillWeightEntries (dryRun, затем запуск).
// 3. backfillAggregatesFromMeals, ...FromGlucose, ...FromBloodPressure,
//    ...FromMovement, ...FromWeights (каждая: dryRun, затем запуск).
// После каждой — npx convex run --component migrations lib:getStatus.
// Формат: npx convex run migrations:run '{"fn": "migrations:<имя>", "dryRun": true}'
// Для prod — те же команды с флагом --prod, в том же порядке.
