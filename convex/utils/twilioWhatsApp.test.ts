import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import logError from "../../lib/utils/logError";
import { sendTwilioWhatsAppCode } from "./twilioWhatsApp";

vi.mock("../../lib/utils/logError", () => ({ default: vi.fn() }));

const PHONE = "+77011234567";
const CODE = "482915";

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status });
}

function loggedText() {
  return JSON.stringify(
    vi.mocked(logError).mock.calls.map(([m, e]) => [
      m,
      e instanceof Error ? e.message : e,
    ]),
  );
}

describe("sendTwilioWhatsAppCode", () => {
  beforeEach(() => {
    vi.stubEnv("TWILIO_ACCOUNT_SID", "ACtest");
    vi.stubEnv("TWILIO_AUTH_TOKEN", "token");
    vi.stubEnv("TWILIO_VERIFY_SERVICE_SID", "VAtest");
    vi.mocked(logError).mockClear();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("201 -> ok, запрос ровно как у входа пациента", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(201, {}));
    vi.stubGlobal("fetch", fetchMock);
    expect(await sendTwilioWhatsAppCode(PHONE, CODE)).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [
      string,
      {
        method: string;
        headers: Record<string, string>;
        body: URLSearchParams;
      },
    ];
    expect(url).toBe("https://verify.twilio.com/v2/Services/VAtest/Verifications");
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toMatch(/^Basic /);
    expect(init.headers["Content-Type"]).toBe(
      "application/x-www-form-urlencoded",
    );
    const body = init.body;
    expect(body.get("To")).toBe(PHONE);
    expect(body.get("Channel")).toBe("whatsapp");
    expect(body.get("CustomCode")).toBe(CODE);
  });

  it("400/63015 -> CHANNEL_UNREACHABLE", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse(400, { code: 63015, message: `bad ${PHONE}` }),
      ),
    );
    expect(await sendTwilioWhatsAppCode(PHONE, CODE)).toEqual({
      ok: false,
      code: "CHANNEL_UNREACHABLE",
    });
    const text = loggedText();
    expect(text).not.toContain(PHONE);
    expect(text).not.toContain(CODE);
  });

  it("429/60203 -> RATE_LIMITED", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(jsonResponse(429, { code: 60203, message: "x" })),
    );
    expect(await sendTwilioWhatsAppCode(PHONE, CODE)).toEqual({
      ok: false,
      code: "RATE_LIMITED",
    });
  });

  it("fetch бросает -> UNKNOWN, хелпер не бросает, логи без кода и номера", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error(`boom ${PHONE}`)),
    );
    expect(await sendTwilioWhatsAppCode(PHONE, CODE)).toEqual({
      ok: false,
      code: "UNKNOWN",
    });
    const text = loggedText();
    expect(text).not.toContain(PHONE);
    expect(text).not.toContain(CODE);
  });

  describe("таймаут (WR-07)", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    function hangingFetch() {
      return vi.fn<typeof fetch>(
        (_url, init) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () =>
              { reject(new DOMException("aborted", "AbortError")); },
            );
          }),
      );
    }

    it("зависший запрос прерывается через 15 с -> UNKNOWN, без исключения", async () => {
      vi.useFakeTimers();
      vi.stubGlobal("fetch", hangingFetch());
      let settled = false;
      const promise = sendTwilioWhatsAppCode(PHONE, CODE).then((r) => {
        settled = true;
        return r;
      });
      await vi.advanceTimersByTimeAsync(14_999);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(await promise).toEqual({ ok: false, code: "UNKNOWN" });
      const text = loggedText();
      expect(text).toContain("WhatsAppOTP timeout");
      expect(text).not.toContain("7011234567");
      expect(text).not.toContain(CODE);
    });

    it("201 -> ok, таймер снят, signal передан в fetch", async () => {
      vi.useFakeTimers();
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValue(jsonResponse(201, {}));
      vi.stubGlobal("fetch", fetchMock);
      expect(await sendTwilioWhatsAppCode(PHONE, CODE)).toEqual({ ok: true });
      expect(vi.getTimerCount()).toBe(0);
      const init = fetchMock.mock.calls[0][1];
      expect(init?.signal).toBeInstanceOf(AbortSignal);
    });
  });

  it("нет TWILIO_* -> SERVICE_UNAVAILABLE без fetch", async () => {
    vi.stubEnv("TWILIO_AUTH_TOKEN", "");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(await sendTwilioWhatsAppCode(PHONE, CODE)).toEqual({
      ok: false,
      code: "SERVICE_UNAVAILABLE",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
