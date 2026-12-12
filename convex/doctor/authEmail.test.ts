import { describe, expect, test, vi } from "vitest";
import { doctorPassword } from "../auth";

// WR-06: базовый Password.authorize берёт email из profile() для всех flow,
// поэтому signIn и reset ищут аккаунт по нормализованному адресу (как signUp).
describe("doctorPassword: нормализация email", () => {
  for (const flow of ["signIn", "reset"] as const) {
    test(`${flow}: аккаунт ищется по trim и lower-case`, async () => {
      const calls: unknown[] = [];
      const ctx = {
        runMutation: vi.fn((_ref: unknown, arg: unknown) => {
          calls.push(arg);
          return Promise.resolve({ ok: true });
        }),
        runQuery: vi.fn(),
        runAction: vi.fn(),
        auth: {},
        storage: {},
      };
      await doctorPassword
        .authorize({ flow, email: "  Doctor@Mail.COM ", password: "x".repeat(12) }, ctx as never)
        .catch(() => undefined);
      const serialized = JSON.stringify(calls);
      expect(serialized).toContain("doctor@mail.com");
      expect(serialized).not.toContain("Doctor@Mail.COM");
    });
  }
});
