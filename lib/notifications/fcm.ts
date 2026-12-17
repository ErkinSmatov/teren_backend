/**
 * Отправка push через Firebase Cloud Messaging (HTTP v1).
 *
 * Приложение на Flutter получает пуши через FCM, старое (Expo) — через
 * Expo Push. Оба вида токенов лежат в pushTokens.expoPushToken; вид
 * определяет isExpoPushToken.
 *
 * Ключ сервисного аккаунта Firebase — переменная окружения
 * FIREBASE_SERVICE_ACCOUNT (JSON одной строкой). В коде его нет.
 */

const EXPO_PUSH_TOKEN_PATTERN = /^ExponentPushToken\[[^\]]+\]$/;
// Токен FCM: длинная строка из букв, цифр, «:», «_» и «-».
const FCM_TOKEN_PATTERN = /^[A-Za-z0-9_:-]{100,4096}$/;

export const isExpoPushToken = (token: string): boolean =>
  EXPO_PUSH_TOKEN_PATTERN.test(token);

export const isValidPushToken = (token: string): boolean =>
  isExpoPushToken(token) || FCM_TOKEN_PATTERN.test(token);

type ServiceAccount = {
  project_id: string;
  client_email: string;
  private_key: string;
};

const readServiceAccount = (): ServiceAccount | null => {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) return null;
  const parsed = JSON.parse(raw) as ServiceAccount;
  if (!parsed.project_id || !parsed.client_email || !parsed.private_key) {
    throw new Error("FIREBASE_SERVICE_ACCOUNT is incomplete");
  }
  return parsed;
};

const base64Url = (bytes: Uint8Array | string): string => {
  const data =
    typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes;
  let binary = "";
  for (const b of data) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

const pemToDer = (pem: string): ArrayBuffer => {
  const body = pem
    .replace(/-----BEGIN PRIVATE KEY-----/, "")
    .replace(/-----END PRIVATE KEY-----/, "")
    .replace(/\s+/g, "");
  const binary = atob(body);
  const der = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) der[i] = binary.charCodeAt(i);
  return der.buffer;
};

/** OAuth-токен Google по JWT сервисного аккаунта (живёт час). */
const getAccessToken = async (account: ServiceAccount): Promise<string> => {
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64Url(
    JSON.stringify({
      iss: account.client_email,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    })
  );
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToDer(account.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(`${header}.${claims}`)
  );
  const jwt = `${header}.${claims}.${base64Url(new Uint8Array(signature))}`;

  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }),
  });
  if (!response.ok) {
    throw new Error(`Google OAuth responded with status ${response.status}`);
  }
  const { access_token } = (await response.json()) as { access_token: string };
  return access_token;
};

export type FcmMessage = {
  token: string;
  title: string;
  body: string;
  data?: Record<string, string>;
  categoryId?: string;
};

export type FcmResult =
  | { status: "ok" }
  | { status: "invalidToken" }
  | { status: "error"; message: string };

// Канал уведомлений Android; приложение создаёт его при запуске.
const ANDROID_CHANNEL_ID = "default";

/**
 * Пуш с кнопками (categoryId) на Android уходит только данными: системный
 * показ FCM кнопок не умеет, их рисует само приложение. iOS берёт текст
 * из aps.alert и кнопки из зарегистрированной категории.
 */
export const toFcmPayload = (message: FcmMessage) => {
  const withActions = message.categoryId !== undefined;
  return {
    message: {
      token: message.token,
      ...(withActions
        ? {}
        : { notification: { title: message.title, body: message.body } }),
      data: {
        ...message.data,
        ...(withActions
          ? {
              categoryId: message.categoryId,
              title: message.title,
              body: message.body,
            }
          : {}),
      },
      android: {
        priority: "HIGH",
        ...(withActions
          ? {}
          : {
              notification: { channel_id: ANDROID_CHANNEL_ID, sound: "default" },
            }),
      },
      apns: {
        payload: {
          aps: {
            sound: "default",
            ...(withActions
              ? {
                  alert: { title: message.title, body: message.body },
                  category: message.categoryId,
                }
              : {}),
          },
        },
      },
    },
  };
};

/**
 * Шлёт сообщения по одному (FCM v1 не принимает пачки).
 * Без FIREBASE_SERVICE_ACCOUNT возвращает null: отправка FCM выключена.
 */
export const sendFcmMessages = async (
  messages: FcmMessage[]
): Promise<FcmResult[] | null> => {
  if (messages.length === 0) return [];
  const account = readServiceAccount();
  if (account === null) return null;

  const accessToken = await getAccessToken(account);
  const url = `https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`;

  const results: FcmResult[] = [];
  for (const message of messages) {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(toFcmPayload(message)),
    });
    if (response.ok) {
      results.push({ status: "ok" });
      continue;
    }
    const text = await response.text();
    // Приложение удалено или токен устарел: такой токен больше не нужен.
    if (response.status === 404 || text.includes("UNREGISTERED")) {
      results.push({ status: "invalidToken" });
      continue;
    }
    results.push({
      status: "error",
      message: `FCM ${response.status}: ${text.slice(0, 300)}`,
    });
  }
  return results;
};
