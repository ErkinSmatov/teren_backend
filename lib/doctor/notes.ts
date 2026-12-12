export const NOTE_MAX_LENGTH = 2000;

export function normalizeNoteText(
  raw: string
):
  | { ok: true; text: string }
  | { ok: false; code: "empty_text" | "too_long" } {
  const text = raw.trim();
  if (text.length === 0) return { ok: false, code: "empty_text" };
  if (text.length > NOTE_MAX_LENGTH) return { ok: false, code: "too_long" };
  return { ok: true, text };
}
