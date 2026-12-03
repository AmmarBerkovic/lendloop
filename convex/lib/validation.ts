import { fail } from "./errors";

export const CATEGORIES = [
  "Power tools",
  "Hand tools",
  "Garden",
  "Kitchen",
  "Camping",
  "Ladders & access",
  "Cleaning",
  "Automotive",
  "Other",
] as const;

export const CONDITIONS = ["new", "good", "fair", "worn"] as const;

export const NAME_MAX = 80;
export const DESCRIPTION_MAX = 500;
export const MAX_LOAN_DAYS = 30;

/**
 * Normalizes user text, then enforces length bounds.
 * Single-line (default): trims and collapses every whitespace run to one space.
 * Multiline: keeps line breaks (CRLF -> LF), collapses other whitespace runs to one
 * space, trims each line, allows at most one blank line in a row, and trims the ends.
 */
export function cleanText(
  value: string,
  opts: { field: string; min: number; max: number; multiline?: boolean },
): string {
  const cleaned = opts.multiline
    ? value
        .replace(/\r\n?/g, "\n")
        .replace(/[^\S\n]+/g, " ")
        .replace(/ *\n */g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim()
    : value.trim().replace(/\s+/g, " ");
  if (cleaned.length < opts.min) {
    fail(
      "INVALID",
      opts.min <= 1 ? `${opts.field} is required.` : `${opts.field} must be at least ${opts.min} characters.`,
    );
  }
  if (cleaned.length > opts.max) {
    fail("INVALID", `${opts.field} must be at most ${opts.max} characters.`);
  }
  return cleaned;
}
