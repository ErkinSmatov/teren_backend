import { decodeBase64, encodeBase64 } from "@oslojs/encoding";

// Шифрование TOTP-секрета врача: AES-256-GCM, AAD = userId (Фаза 80, D-06).
// Ключ TOTP_ENC_KEY: base64 ровно 32 байта, лежит в env Convex. Ничего не логируется.
async function loadKey(): Promise<CryptoKey> {
  const raw = process.env.TOTP_ENC_KEY;
  let bytes: Uint8Array | null = null;
  if (raw) {
    try {
      bytes = decodeBase64(raw);
    } catch {
      bytes = null;
    }
  }
  if (bytes?.length !== 32) {
    throw new Error("TOTP_ENC_KEY не задан или неверной длины");
  }
  return await crypto.subtle.importKey("raw", bytes as BufferSource, "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}

export async function encryptTotpSecret(
  userId: string,
  secretBase32: string
): Promise<{ secretCipher: string; iv: string }> {
  const key = await loadKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const additionalData = new TextEncoder().encode(userId);
  const enc = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData },
    key,
    new TextEncoder().encode(secretBase32)
  );
  return { secretCipher: encodeBase64(new Uint8Array(enc)), iv: encodeBase64(iv) };
}

export async function decryptTotpSecret(
  userId: string,
  data: { secretCipher: string; iv: string }
): Promise<string> {
  const key = await loadKey();
  const dec = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: decodeBase64(data.iv) as BufferSource,
      additionalData: new TextEncoder().encode(userId),
    },
    key,
    decodeBase64(data.secretCipher) as BufferSource
  );
  return new TextDecoder().decode(dec);
}
