import { describe, expect, test } from "vitest";
import * as OTPAuth from "otpauth";
import { getAuthSessionId, getAuthUserId } from "@convex-dev/auth/server";
import { makeTest } from "./test.setup";

describe("smoke", () => {
  test("otpauth", () => {
    const secret = new OTPAuth.Secret({ size: 20 });
    const totp = new OTPAuth.TOTP({
      secret,
      digits: 6,
      period: 30,
      algorithm: "SHA1",
      issuer: "TerenDesk",
      label: "a@b.kz",
    });
    const token = totp.generate();
    expect(totp.validate({ token, window: 1 })).toBe(0);
    const wrong = token === "000000" ? "111111" : "000000";
    expect(totp.validate({ token: wrong, window: 1 })).toBeNull();
    expect(totp.toString().startsWith("otpauth://totp/")).toBe(true);
  });

  test("identity", async () => {
    const t = makeTest();
    const { userId, sessionId } = await t.run(async (ctx) => {
      const userId = await ctx.db.insert("users", {});
      const sessionId = await ctx.db.insert("authSessions", {
        userId,
        expirationTime: Date.now() + 60_000,
      });
      return { userId, sessionId };
    });
    const result = await t
      .withIdentity({ subject: userId + "|" + sessionId })
      .run((ctx) =>
        Promise.all([getAuthUserId(ctx), getAuthSessionId(ctx)]),
      );
    expect(result).toEqual([userId, sessionId]);
  });

  test("crypto.subtle", async () => {
    const raw = crypto.getRandomValues(new Uint8Array(32));
    const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, [
      "encrypt",
      "decrypt",
    ]);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const additionalData = new TextEncoder().encode("doctor-1");
    const plain = new TextEncoder().encode("secret-base32");
    const enc = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData },
      key,
      plain,
    );
    const dec = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv, additionalData },
      key,
      enc,
    );
    expect(new TextDecoder().decode(dec)).toBe("secret-base32");
  });
});
