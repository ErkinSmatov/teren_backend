import * as OTPAuth from "otpauth";

// D-07: 2FA привязан к сессии и живёт 12 часов.
export const TWO_FACTOR_TTL_MS = 12 * 60 * 60 * 1000;
const PERIOD_S = 30;

export function createTotpSecret(): string {
  return new OTPAuth.Secret({ size: 20 }).base32;
}

function makeTotp(secretBase32: string, label: string) {
  return new OTPAuth.TOTP({
    issuer: "TerenDesk",
    label,
    secret: OTPAuth.Secret.fromBase32(secretBase32),
    digits: 6,
    period: PERIOD_S,
    algorithm: "SHA1",
  });
}

export function buildTotpUri(secretBase32: string, label: string): string {
  return makeTotp(secretBase32, label).toString();
}

// Возвращает номер 30-секундного шага или null (неверный код или повтор шага).
export function matchTotpStep(
  secretBase32: string,
  code: string,
  now: number,
  lastUsedStep: number | undefined
): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const delta = makeTotp(secretBase32, "x").validate({
    token: code,
    timestamp: now,
    window: 1,
  });
  if (delta === null) return null;
  const step = Math.floor(now / (PERIOD_S * 1000)) + delta;
  if (lastUsedStep !== undefined && step <= lastUsedStep) return null;
  return step;
}
