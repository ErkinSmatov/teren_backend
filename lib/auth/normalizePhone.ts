// Серверная нормализация номера в E.164 (Фаза 81). Чистый модуль без
// runtime-импортов Convex. Список стран и длины те же, что у входа пациента
// (PHONE_COUNTRIES), поэтому результат совпадает с toE164 приложения.
import { PHONE_COUNTRIES, type PhoneCountry } from "./phoneCountries";

const E164_PATTERN = /^\+[1-9]\d{7,14}$/;

// Сначала длинные коды: при равной длине остаётся порядок списка (для "7" это KZ).
const COUNTRIES_BY_DIAL_LENGTH = [...PHONE_COUNTRIES].sort(
  (a, b) => b.dialCode.length - a.dialCode.length
);

/** Страна по номеру в E.164: наибольший совпавший dialCode, для "7" это KZ. */
export function findCountryByE164(e164: string): PhoneCountry | null {
  const digits = e164.replace(/\D/g, "");
  if (digits.length === 0) return null;
  return (
    COUNTRIES_BY_DIAL_LENGTH.find((c) => digits.startsWith(c.dialCode)) ?? null
  );
}

/**
 * Приводит введённый врачом номер к E.164. Ввод с "+" определяет страну сам,
 * без "+" используется countryIso (по умолчанию вызывающий передаёт "KZ").
 * Возвращает null, если номер вне 11 стран входа или длина не совпадает.
 */
export function normalizePhone(countryIso: string, raw: string): string | null {
  const trimmed = raw.trim();
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length === 0) return null;

  let country: PhoneCountry | null;
  let national: string;
  if (trimmed.startsWith("+")) {
    country = findCountryByE164(`+${digits}`);
    if (!country) return null;
    national = digits.slice(country.dialCode.length);
  } else {
    country = PHONE_COUNTRIES.find((c) => c.iso === countryIso) ?? null;
    if (!country) return null;
    national = digits;
    if (
      country.dialCode === "7" &&
      digits.length === 11 &&
      (digits.startsWith("7") || digits.startsWith("8"))
    ) {
      national = digits.slice(1);
    } else if (
      digits.startsWith(country.dialCode) &&
      digits.length === country.dialCode.length + country.nationalDigits
    ) {
      national = digits.slice(country.dialCode.length);
    }
  }

  if (national.length !== country.nationalDigits) return null;
  const e164 = `+${country.dialCode}${national}`;
  return E164_PATTERN.test(e164) ? e164 : null;
}
