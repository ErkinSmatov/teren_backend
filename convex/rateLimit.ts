import { getAuthUserId } from "@convex-dev/auth/server";
import { HOUR, MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import { components } from "./_generated/api";

const DAY = 24 * HOUR;

/** Все лимиты приложения. Окно фиксированное, счётчики в компоненте. */
export const rateLimiter = new RateLimiter(components.rateLimiter, {
  // Ключ — userId: анализы ИИ (фото, описание, правка) в сутки.
  aiFeatures: {
    kind: "fixed window",
    rate: 50,
    period: DAY,
  },
  observerCodeRedeem: {
    kind: "fixed window",
    rate: 10,
    period: HOUR,
  },
  // Ключ — пара `${observerId}:${code}`: повторные попытки одного аккаунта
  // против одного кода. Ключ НЕ сам код: иначе чужой аккаунт мог бы за 10
  // вызовов заблокировать код для всех законных наблюдателей, а перебор
  // 100 000 значений делал бы по одной попытке на код и лимит не срабатывал.
  // От перебора через новые аккаунты защищает observerCodeGlobal.
  // Фактически ключ — observerGuessKey(observerId, code) из connectHmac.ts,
  // общий для observers/redeemCode и doctor/connect/redeemPatientCode (81-21).
  observerCodeGuess: {
    kind: "fixed window",
    rate: 5,
    period: HOUR,
  },
  // Вызывается без key (один счётчик на деплоймент), как otpSendGlobal:
  // потолок попыток подбора 5-значного кода суммарно по всем аккаунтам.
  // Значение поднимается при росте аудитории.
  observerCodeGlobal: {
    kind: "fixed window",
    rate: 300,
    period: HOUR,
  },
  // Ключ — mealId (см. retryProcessDetectedItems.ts, план 07-03), а не
  // userId: ограничивает число повторных попыток фонового шага для ОДНОГО
  // конкретного блюда независимо от общего лимита aiFeatures.
  mealRetry: {
    kind: "fixed window",
    rate: 10,
    period: HOUR,
  },
  // Ключ — номер телефона, общий для обоих каналов (Telegram и WhatsApp).
  // Защищает платную отправку ($0.01 Telegram, Twilio) от спама.
  otpSend: {
    kind: "fixed window",
    rate: 5,
    period: HOUR,
  },
  // Вызывается без key (один счётчик на деплоймент): закрывает обход otpSend
  // перебором номеров. 500 кодов/сутки ≈ $5 Telegram; значение поднимается
  // при росте аудитории.
  otpSendGlobal: {
    kind: "fixed window",
    rate: 500,
    period: DAY,
  },
  // Фаза 80, D-03. Ключ — нормализованный email: регистрация врача.
  doctorSignUp: {
    kind: "fixed window",
    rate: 5,
    period: HOUR,
  },
  // Без key (один счётчик на деплоймент), как otpSendGlobal: защита от
  // массовых регистраций врачей.
  doctorSignUpGlobal: {
    kind: "fixed window",
    rate: 200,
    period: DAY,
  },
  // Ключ — email: письма сброса пароля, защита чужих ящиков от спама.
  doctorEmailSend: {
    kind: "fixed window",
    rate: 5,
    period: HOUR,
  },
  // Ключ — userId. Расходуется только при неверном TOTP-коде; 6-я ошибка
  // за 15 минут блокирует.
  doctorTotpFail: {
    kind: "fixed window",
    rate: 5,
    period: 15 * MINUTE,
  },
  // Фаза 81, R-2: лимиты врачебных WhatsApp-кодов отделены от otpSend и
  // otpSendGlobal, чтобы врачи не расходовали бюджет входа пациентов.
  // Ключ — doctorUserId; списывается только для новой пары (врач, номер).
  connectNewNumbers: {
    kind: "fixed window",
    rate: 20,
    period: DAY,
  },
  // Ключ — phoneLimiterKey(e164): HMAC-SHA-256 с CONNECT_HASH_SECRET
  // (convex/connect/utils/codeHash.ts); без секрета номер из ключа не
  // восстановить перебором. Строки компонента rate-limiter не удаляются
  // автоматически, поэтому открытый номер в них попасть не должен (PII).
  connectPhoneSend: {
    kind: "fixed window",
    rate: 3,
    period: HOUR,
  },
  // Без key (один счётчик на деплоймент): потолок врачебных отправок.
  connectGlobal: {
    kind: "fixed window",
    rate: 200,
    period: DAY,
  },
  // Ключ — doctorUserId: вводы кода подтверждения номера.
  connectCodeAttempt: {
    kind: "fixed window",
    rate: 30,
    period: HOUR,
  },
});

/** Остаток лимита ИИ для клиента (хук useRateLimit). */
export const { getRateLimit: getAiFeaturesRateLimit, getServerTime } =
  rateLimiter.hookAPI("aiFeatures", {
    key: async (ctx) => (await getAuthUserId(ctx)) ?? "anonymous",
  });
