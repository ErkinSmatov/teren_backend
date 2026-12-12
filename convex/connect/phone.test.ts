// Тесты чистых модулей нормализации и маски номера (Фаза 81, план 01).
import { describe, expect, test } from "vitest";
import {
  PHONE_COUNTRIES,
  formatNationalNumber,
  toE164,
} from "@/lib/auth/phoneCountries";
import { findCountryByE164, normalizePhone } from "@/lib/auth/normalizePhone";
import { maskPhoneForDoctor } from "@/lib/auth/phoneMask";

describe("normalizePhone", () => {
  test("казахстанский номер в разных видах даёт один E.164", () => {
    expect(normalizePhone("KZ", "8 701 123 45 67")).toBe("+77011234567");
    expect(normalizePhone("KZ", "+7 (701) 123-45-67")).toBe("+77011234567");
    expect(normalizePhone("KZ", "7011234567")).toBe("+77011234567");
    expect(normalizePhone("KZ", "77011234567")).toBe("+77011234567");
  });

  test("другие страны: по iso и по явному плюсу", () => {
    expect(normalizePhone("UZ", "90 123 45 67")).toBe("+998901234567");
    expect(normalizePhone("KZ", "+998 90 123 45 67")).toBe("+998901234567");
    expect(normalizePhone("UZ", "998901234567")).toBe("+998901234567");
  });

  test("недопустимые номера дают null", () => {
    expect(normalizePhone("KZ", "70112345")).toBeNull();
    expect(normalizePhone("KZ", "+1 202 555 0100")).toBeNull();
    expect(normalizePhone("XX", "7011234567")).toBeNull();
    expect(normalizePhone("KZ", "abc")).toBeNull();
    expect(normalizePhone("KZ", "")).toBeNull();
    expect(normalizePhone("KZ", "701123456789")).toBeNull();
  });

  test("эквивалентность toE164 для каждой страны", () => {
    for (const country of PHONE_COUNTRIES) {
      const digits = "1".repeat(country.nationalDigits);
      expect(normalizePhone(country.iso, formatNationalNumber(country, digits))).toBe(
        toE164(country, digits)
      );
    }
  });
});

describe("findCountryByE164", () => {
  test("определяет страну по коду", () => {
    expect(findCountryByE164("+998901234567")?.dialCode).toBe("998");
    expect(findCountryByE164("+77011234567")?.iso).toBe("KZ");
    expect(findCountryByE164("+12025550100")).toBeNull();
  });
});

describe("maskPhoneForDoctor", () => {
  test("оставляет код страны и последние 4 цифры", () => {
    expect(maskPhoneForDoctor("+77011234567")).toBe("+7 *** ***-45-67");
    expect(maskPhoneForDoctor("+998901234567")).toBe("+998 *** ***-45-67");
  });

  test("не раскрывает остальные цифры", () => {
    const masked = maskPhoneForDoctor("+77019876543");
    expect(masked).toBe("+7 *** ***-65-43");
    expect(masked.replace(/\D/g, "")).toBe("76543");
  });

  test("неизвестная страна: маска без кода", () => {
    expect(maskPhoneForDoctor("+12025550100")).toBe("+*** ***-01-00");
  });
});
