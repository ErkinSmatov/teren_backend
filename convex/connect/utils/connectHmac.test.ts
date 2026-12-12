import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import logError from "../../../lib/utils/logError";
import { connectHmacHex, observerGuessKey } from "./connectHmac";

vi.mock("../../../lib/utils/logError", () => ({ default: vi.fn() }));

const SECRET = "test-connect-hash-secret-0123456789abcdef";
const PHONE = "+77011234567";

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function sha256Hex(input: string): Promise<string> {
  return toHex(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input)),
  );
}

async function referenceHmac(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return toHex(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)),
  );
}

function loggedText() {
  return JSON.stringify(
    vi.mocked(logError).mock.calls.map(([m, e]) => [
      m,
      e instanceof Error ? e.message : e,
    ]),
  );
}

describe("connectHmac", () => {
  beforeEach(() => {
    vi.mocked(logError).mockClear();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("возвращает 64 hex-символа и детерминирован", async () => {
    const a = await connectHmacHex("phone", PHONE);
    const b = await connectHmacHex("phone", PHONE);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).toBe(b);
  });

  it("совпадает с независимо посчитанным HMAC", async () => {
    expect(await connectHmacHex("phone", PHONE)).toBe(
      await referenceHmac(SECRET, `phone:${PHONE}`),
    );
  });

  it("не равен неподсоленному SHA-256", async () => {
    const h = await connectHmacHex("phone", PHONE);
    expect(h).not.toBe(await sha256Hex(`connect:${PHONE}`));
    expect(h).not.toBe(await sha256Hex(`phone:${PHONE}`));
  });

  it("меняется при смене секрета", async () => {
    const before = await connectHmacHex("phone", PHONE);
    vi.stubEnv("CONNECT_HASH_SECRET", "another-secret-value-0123456789abcdefgh");
    const after = await connectHmacHex("phone", PHONE);
    expect(after).toMatch(/^[0-9a-f]{64}$/);
    expect(after).not.toBe(before);
  });

  it("разные домены дают разные результаты", async () => {
    expect(await connectHmacHex("code", "x")).not.toBe(
      await connectHmacHex("phone", "x"),
    );
  });

  it("пустой секрет: null без исключения, лог без секрета и input", async () => {
    vi.stubEnv("CONNECT_HASH_SECRET", "");
    expect(await connectHmacHex("phone", PHONE)).toBeNull();
    expect(logError).toHaveBeenCalled();
    expect(loggedText()).not.toContain(PHONE);
  });

  it("секрет длиной 31: null, лог без секрета и input", async () => {
    const short = "s".repeat(31);
    vi.stubEnv("CONNECT_HASH_SECRET", short);
    expect(await connectHmacHex("phone", PHONE)).toBeNull();
    expect(logError).toHaveBeenCalled();
    expect(loggedText()).not.toContain(short);
    expect(loggedText()).not.toContain(PHONE);
  });

  it("observerGuessKey: домен guess, без открытого кода, зависит от observerId", async () => {
    const k = await observerGuessKey("u1", "12345");
    expect(k).toBe(await connectHmacHex("guess", "u1:12345"));
    expect(k).not.toContain("12345");
    expect(k).not.toBe(await observerGuessKey("u2", "12345"));
  });
});
