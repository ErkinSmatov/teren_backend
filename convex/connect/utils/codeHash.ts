// Фаза 81: хеши подключения пациента. Открытый код и номер в базе и в
// строках компонента rate-limiter не хранятся. Оба значения считаются как
// HMAC-SHA-256 с серверным секретом CONNECT_HASH_SECRET (connectHmac.ts):
// без секрета перебор 6-значного кода или номера по дампу невозможен.
// Без секрета функции возвращают null (fail closed), вызывающие отказывают значением.

import { connectHmacHex } from "./connectHmac";

// HMAC от `${connectionId}:${code}` (codeHash в phoneConnections), домен "code".
export async function hashConnectCode(
  connectionId: string,
  code: string,
): Promise<string | null> {
  return await connectHmacHex("code", `${connectionId}:${code}`);
}

// Сравнение без раннего выхода по содержимому.
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

// Ключ лимитера connectPhoneSend: HMAC от e164, домен "phone".
// Строки rate-limiter бессрочны, открытый номер в них попасть не должен.
export async function phoneLimiterKey(e164: string): Promise<string | null> {
  return await connectHmacHex("phone", e164);
}
