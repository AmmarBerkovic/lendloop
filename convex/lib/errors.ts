import { ConvexError } from "convex/values";
import type { Doc } from "../_generated/dataModel";

const CODES = ["UNAUTHENTICATED", "FORBIDDEN", "NOT_FOUND", "INVALID", "CONFLICT"] as const;

/** Broad category of a failure; stable across messages (maps onto HTTP-like semantics). */
export type ErrorCode = (typeof CODES)[number];

type ErrorDef = { code: ErrorCode; message: string };
type Status = Doc<"borrowRequests">["status"];

/**
 * Every error the backend can raise, keyed by its specific reason. Messages are
 * user-facing and live only here; entries that need details are functions.
 * A future i18n layer could key translations on the reason.
 */
const CATALOG = {
  // Authentication
  NOT_SIGNED_IN: { code: "UNAUTHENTICATED", message: "Please sign in." },
  ACCOUNT_NOT_READY: {
    code: "UNAUTHENTICATED",
    message: "Your account is not set up yet. Please reload.",
  },

  // Authorization
  NOT_ADMIN: { code: "FORBIDDEN", message: "Admin access required." },
  NOT_TOOL_OWNER: { code: "FORBIDDEN", message: "You do not own this tool." },
  NOT_REQUEST_PARTY: { code: "FORBIDDEN", message: "You are not a party to this request." },
  NOT_REQUEST_OWNER: { code: "FORBIDDEN", message: "Only the tool owner can do this." },
  NOT_BORROWER: { code: "FORBIDDEN", message: "Only the borrower can cancel a request." },
  OWN_TOOL: { code: "FORBIDDEN", message: "You cannot borrow your own tool." },

  // Lookups
  TOOL_NOT_FOUND: { code: "NOT_FOUND", message: "Tool not found." },
  REQUEST_NOT_FOUND: { code: "NOT_FOUND", message: "Request not found." },
  USER_NOT_FOUND: { code: "NOT_FOUND", message: "User not found." },
  NO_USER_WITH_EMAIL: (email: string) => ({
    code: "NOT_FOUND",
    message: `No user with email ${email}. Sign in once first.`,
  }),

  // Input validation
  FIELD_REQUIRED: (field: string) => ({ code: "INVALID", message: `${field} is required.` }),
  FIELD_TOO_SHORT: (field: string, min: number) => ({
    code: "INVALID",
    message: `${field} must be at least ${min} characters.`,
  }),
  FIELD_TOO_LONG: (field: string, max: number) => ({
    code: "INVALID",
    message: `${field} must be at most ${max} characters.`,
  }),
  UNKNOWN_CATEGORY: { code: "INVALID", message: "Unknown category." },
  MISSING_EMAIL: { code: "INVALID", message: "Your account has no email address." },
  INVALID_DATES: { code: "INVALID", message: "Dates must be valid YYYY-MM-DD dates." },
  START_IN_PAST: { code: "INVALID", message: "Start date cannot be in the past." },
  END_BEFORE_START: { code: "INVALID", message: "End date cannot be before the start date." },
  LOAN_TOO_LONG: (maxDays: number) => ({
    code: "INVALID",
    message: `A loan can last at most ${maxDays} days.`,
  }),
  INVALID_IDEMPOTENCY_KEY: { code: "INVALID", message: "Invalid idempotencyKey." },
  INVALID_REQUEST_ID: { code: "INVALID", message: "Invalid requestId." },
  DETAIL_TOO_LONG: { code: "INVALID", message: "Detail too long." },

  // Lending rules / state
  INVALID_TRANSITION: (status: Status, to: Status) => ({
    code: "CONFLICT",
    message: `This request is ${status}, so it cannot be ${to}.`,
  }),
  DUPLICATE_REQUEST: {
    code: "CONFLICT",
    message: "You already have a request for this tool that overlaps these dates.",
  },
  DATES_PASSED: { code: "CONFLICT", message: "These dates have passed. Decline the request instead." },
  LOAN_OVERLAP: {
    code: "CONFLICT",
    message: "These dates overlap a loan that is already approved for this tool.",
  },
  TOOL_ON_LOAN: {
    code: "CONFLICT",
    message: "This tool has an approved loan. Mark it returned before removing it.",
  },
  DUPLICATE_EMAIL: (email: string) => ({
    code: "CONFLICT",
    message: `Multiple users share email ${email}; refusing to promote.`,
  }),
} satisfies Record<string, ErrorDef | ((...args: never[]) => ErrorDef)>;

type Catalog = typeof CATALOG;

/** Specific reason of a failure; what tests and clients should switch on. */
export type ErrorReason = keyof Catalog;

/** Arguments a reason needs: none for fixed messages, the function's params otherwise. */
type ReasonArgs<R extends ErrorReason> = Catalog[R] extends (...args: infer A) => ErrorDef ? A : [];

/** Payload of every ConvexError the backend throws. */
export type AppErrorData = { code: ErrorCode; reason: ErrorReason; message: string };

/**
 * Throws the catalog error for `reason`, e.g. `fail("TOOL_NOT_FOUND")` or
 * `fail("LOAN_TOO_LONG", MAX_LOAN_DAYS)`. Arguments are type-checked per reason.
 */
export function fail<R extends ErrorReason>(reason: R, ...args: ReasonArgs<R>): never {
  const entry: ErrorDef | ((...a: never[]) => ErrorDef) = CATALOG[reason];
  // The signature of `fail` already ties `args` to this reason's parameters.
  const { code, message } = typeof entry === "function" ? entry(...(args as never[])) : entry;
  throw new ConvexError<AppErrorData>({ code, reason, message });
}

/**
 * Reads an error thrown by `fail` (directly, via ctx.runMutation, or from a
 * client call). Returns null for anything else: network failures, bugs, or
 * errors from other code.
 */
export function parseAppError(e: unknown): AppErrorData | null {
  if (!(e instanceof ConvexError)) return null;
  const data: unknown = e.data;
  if (
    data &&
    typeof data === "object" &&
    "code" in data &&
    "reason" in data &&
    "message" in data &&
    typeof data.code === "string" &&
    (CODES as readonly string[]).includes(data.code) &&
    typeof data.reason === "string" &&
    Object.hasOwn(CATALOG, data.reason) &&
    typeof data.message === "string"
  ) {
    return data as AppErrorData;
  }
  return null;
}
