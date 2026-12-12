import { describe, expect, it } from "vitest";
import { STEPS_GOAL_PER_DAY } from "./goals";
import { mealTypeFor } from "./mealType";
import { patientDisplayName } from "./patientLabel";
import { NOTE_MAX_LENGTH, normalizeNoteText } from "./notes";

// Алматы UTC+5: Date.getTimezoneOffset() = -300.
const ALMATY = -300;
const at = (h: number, m: number, offset = ALMATY) =>
  Date.UTC(2026, 0, 15, h, m) + offset * 60_000;

describe("goals", () => {
  it("цель шагов 8000", () => {
    expect(STEPS_GOAL_PER_DAY).toBe(8000);
  });
});

describe("mealTypeFor", () => {
  it.each([
    [7, 0, "breakfast"],
    [10, 59, "breakfast"],
    [11, 0, "snack"],
    [12, 0, "lunch"],
    [15, 59, "lunch"],
    [16, 0, "snack"],
    [18, 0, "dinner"],
    [21, 59, "dinner"],
    [22, 0, "snack"],
    [3, 0, "snack"],
  ])("локальные %i:%i -> %s", (h, m, expected) => {
    expect(mealTypeFor(at(h, m), ALMATY)).toBe(expected);
  });

  it("учитывает пояс пациента", () => {
    const utc = Date.UTC(2026, 0, 15, 7, 0);
    expect(mealTypeFor(utc, 0)).toBe("breakfast");
    expect(mealTypeFor(utc, ALMATY)).toBe("lunch");
  });
});

describe("patientDisplayName", () => {
  it("берёт имя", () => {
    expect(patientDisplayName("Айгерим Сапарова", 3)).toBe("Айгерим Сапарова");
    expect(patientDisplayName("  Иван  ", 3)).toBe("Иван");
  });
  it("иначе Пациент №N", () => {
    for (const v of [undefined, null, "", "   "]) {
      expect(patientDisplayName(v, 7)).toBe("Пациент №7");
    }
  });
});

describe("normalizeNoteText", () => {
  it("trim, переносы сохраняются", () => {
    expect(normalizeNoteText("  текст\nстрока  ")).toEqual({
      ok: true,
      text: "текст\nстрока",
    });
  });
  it("пустой текст", () => {
    expect(normalizeNoteText("   ")).toEqual({ ok: false, code: "empty_text" });
  });
  it("границы длины", () => {
    expect(normalizeNoteText("a".repeat(NOTE_MAX_LENGTH)).ok).toBe(true);
    expect(normalizeNoteText("a".repeat(NOTE_MAX_LENGTH + 1))).toEqual({
      ok: false,
      code: "too_long",
    });
    expect(normalizeNoteText(" " + "a".repeat(NOTE_MAX_LENGTH) + " ").ok).toBe(true);
  });
});
