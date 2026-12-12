// Фаза 81: HMAC-SHA-256 с серверным секретом CONNECT_HASH_SECRET.
//
// Зачем секрет (WR-02/WR-03): E.164-номер и 6-значный код имеют малое
// пространство значений. Неподсоленный SHA-256 из дампа базы или строк
// rate-limiter перебирается офлайн за секунды. HMAC с секретом из env
// без доступа к deployment перебрать нельзя.
//
// Fail closed: без секрета (или короче минимума) функции возвращают null и
// не бросают. Вызывающие отвечают значением { ok: false, code } ДО списания
// лимитов и не бросают после limit( (R9 doctorGate).
//
// Ключ намеренно не кэшируется: при ротации секрета новое значение
// действует сразу. Секрет и вход в логи не попадают.

import logError from "@/lib/utils/logError";

export const CONNECT_HASH_SECRET_MIN_LENGTH = 32;

export type ConnectHmacDomain = "code" | "phone" | "guess";

async function loadKey(): Promise<CryptoKey | null> {
  const secret = process.env.CONNECT_HASH_SECRET;
  if (!secret || secret.length < CONNECT_HASH_SECRET_MIN_LENGTH) {
    logError(
      "connect hash config error",
      new Error("CONNECT_HASH_SECRET is not set or too short"),
    );
    return null;
  }
  return await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
}

// HMAC-SHA-256 hex от `${domain}:${input}`; null, если секрета нет.
export async function connectHmacHex(
  domain: ConnectHmacDomain,
  input: string,
): Promise<string | null> {
  try {
    const key = await loadKey();
    if (!key) return null;
    const sig = await crypto.subtle.sign(
      "HMAC",
      key,
      new TextEncoder().encode(`${domain}:${input}`),
    );
    return Array.from(new Uint8Array(sig))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  } catch {
    logError("connect hash error", new Error("hmac failed"));
    return null;
  }
}

// Общий ключ лимитера observerCodeGuess.
export async function observerGuessKey(
  observerId: string,
  code: string,
): Promise<string | null> {
  return await connectHmacHex("guess", `${observerId}:${code}`);
}
