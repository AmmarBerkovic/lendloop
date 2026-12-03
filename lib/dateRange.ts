import { daysInclusive, isIsoDate } from "@/convex/lib/dates";
import { MAX_LOAN_DAYS } from "@/convex/lib/validation";

/** Client-side mirror of the server's date rules (requests.create); the server stays authoritative. */
export function validateRange(start: string, end: string, today: string): string | null {
  if (!isIsoDate(start) || !isIsoDate(end)) return "Choose a start and end date.";
  if (start < today) return "Start date cannot be in the past.";
  if (end < start) return "End date cannot be before the start date.";
  if (daysInclusive(start, end) > MAX_LOAN_DAYS) {
    return `A loan can last at most ${MAX_LOAN_DAYS} days.`;
  }
  return null;
}
