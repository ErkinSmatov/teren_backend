import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Интервал 30 минут обязан совпадать с MEAL_REMINDER_WINDOW_MINUTES из
// lib/notifications/reminderSchedule.ts: окно шире интервала приводит к
// попыткам двойной отправки (гасится дедупликацией, но создаёт лишнюю
// работу), уже интервала — к пропуску точек у части часовых поясов.
// Ежечасный интервал недостаточен: есть часовые пояса со смещением в 30 и
// 45 минут, для них локальные 9:00 никогда не попали бы в границу часа.
crons.interval(
  "check scheduled pushes",
  { minutes: 30 },
  internal.notifications.checkScheduledPushes.default
);

// Часового интервала достаточно: срок pending 14 суток, а respondToRequest и
// getIncomingRequests дополнительно проверяют isPendingExpired, так что
// задержка до часа не открывает доступ.
crons.interval(
  "expire pending observer links",
  { hours: 1 },
  internal.observers.expirePendingLinks.default
);

// Сроки подключений по номеру: неподтверждённая строка 1 сутки, ожидание
// установки 30 дней от подтверждения, показ «Истекло» 7 дней (D-08, R-3).
crons.interval(
  "expire phone connections",
  { hours: 1 },
  internal.connect.expirePhoneConnections.default
);

export default crons;
