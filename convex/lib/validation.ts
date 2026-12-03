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

/** Trims and collapses internal whitespace runs, then enforces length bounds. */
export function cleanText(
  value: string,
  opts: { field: string; min: number; max: number },
): string {
  const cleaned = value.trim().replace(/\s+/g, " ");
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
