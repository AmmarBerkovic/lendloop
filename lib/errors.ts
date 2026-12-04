import { ConvexError } from "convex/values";
import { parseAppError } from "@/convex/lib/errors";

const FALLBACK = "Something went wrong. Please try again.";

/**
 * Message to show a user for a failed Convex call. Backend failures carry a
 * catalog message (convex/lib/errors.ts); anything else (network, unexpected)
 * gets a generic message instead of leaking internals.
 */
export function errorMessage(e: unknown): string {
  const appError = parseAppError(e);
  if (appError) return appError.message;
  if (e instanceof ConvexError && typeof e.data === "string") return e.data;
  return FALLBACK;
}
