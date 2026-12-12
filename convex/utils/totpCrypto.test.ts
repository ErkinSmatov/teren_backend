import { beforeEach, describe, expect, test } from "vitest";
import * as OTPAuth from "otpauth";
import { encodeBase64 } from "@oslojs/encoding";
import { decryptTotpSecret, encryptTotpSecret } from "./totpCrypto";
import { createTotpSecret, matchTotpStep, buildTotpUri } from "./totp";

beforeEach(() => {
  process.env.TOTP_ENC_KEY = encodeBase64(crypto.getRandomValues(new Uint8Array(32)));
});

describe("totpCrypto", () => {
  test("encrypt -> decrypt", async () => {
    const s = createTotpSecret();
    const enc = await encryptTotpSecret("u1", s);
    expect(await decryptTotpSecret("u1", enc)).toBe(s);
  });
  test("другой userId (AAD) бросает", async () => {
    const enc = await encryptTotpSecret("u1", createTotpSecret());
    await expect(decryptTotpSecret("u2", enc)).rejects.toThrow();
  });
  test("шифртекст не содержит секрет, iv различаются", async () => {
    const s = createTotpSecret();
    const a = await encryptTotpSecret("u1", s);
    const b = await encryptTotpSecret("u1", s);
    expect(a.secretCipher).not.toContain(s);
    expect(a.iv).not.toBe(b.iv);
  });
  test("нет ключа", async () => {
    delete process.env.TOTP_ENC_KEY;
    await expect(encryptTotpSecret("u1", "AAAA")).rejects.toThrow("TOTP_ENC_KEY");
  });
  test("ключ неверной длины", async () => {
    process.env.TOTP_ENC_KEY = encodeBase64(new Uint8Array(16));
    await expect(encryptTotpSecret("u1", "AAAA")).rejects.toThrow("TOTP_ENC_KEY");
  });
});

describe("matchTotpStep", () => {
  const secret = createTotpSecret();
  const now = 1_800_000_000_000;
  const gen = (ts: number) =>
    new OTPAuth.TOTP({
      secret: OTPAuth.Secret.fromBase32(secret),
      digits: 6,
      period: 30,
      algorithm: "SHA1",
    }).generate({ timestamp: ts });
  const step = Math.floor(now / 30000);

  test("верный код текущего шага", () => {
    expect(matchTotpStep(secret, gen(now), now, undefined)).toBe(step);
  });
  test("повтор шага отклоняется", () => {
    expect(matchTotpStep(secret, gen(now), now, step)).toBeNull();
  });
  test("неверный код и неверный формат", () => {
    const good = gen(now);
    const bad = good === "000000" ? "111111" : "000000";
    expect(matchTotpStep(secret, bad, now, undefined)).toBeNull();
    expect(matchTotpStep(secret, "12345", now, undefined)).toBeNull();
  });
  test("соседний шаг (window 1)", () => {
    expect(matchTotpStep(secret, gen(now - 30000), now, undefined)).toBe(step - 1);
  });
  test("uri", () => {
    expect(buildTotpUri(secret, "a@b.kz").startsWith("otpauth://totp/TerenDesk")).toBe(true);
  });
});
