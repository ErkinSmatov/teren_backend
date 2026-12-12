// Маска номера для кабинета врача (D-11): только код страны и последние 4
// цифры. Не путать с maskPhone из observerSummary.ts и otpErrors.ts, у них
// другие форматы.
import { findCountryByE164 } from "./normalizePhone";

export function maskPhoneForDoctor(e164: string): string {
  const digits = e164.replace(/\D/g, "");
  const last4 = digits.slice(-4);
  if (last4.length < 4) return "+*** ***-**-**";
  const country = findCountryByE164(e164);
  const prefix = country ? `+${country.dialCode} ***` : "+***";
  return `${prefix} ***-${last4.slice(0, 2)}-${last4.slice(2)}`;
}
