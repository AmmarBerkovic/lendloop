import { ConvexError } from "convex/values";

const FALLBACK = "Something went wrong. Please try again.";

/**
 * Message to show a user for a failed Convex call. Backend failures are
 * `ConvexError<{ code, message }>` (convex/lib/errors.ts); anything else
 * (network, unexpected) gets a generic message instead of leaking internals.
 */
export function errorMessage(e: unknown): string {
  if (e instanceof ConvexError) {
    const data: unknown = e.data;
    if (typeof data === "string") return data;
    if (data && typeof data === "object" && "message" in data && typeof data.message === "string") {
      return data.message;
    }
  }
  return FALLBACK;
}
