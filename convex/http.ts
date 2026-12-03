import { httpRouter } from "convex/server";
import { ConvexError } from "convex/values";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import type { ActionCtx } from "./_generated/server";
import { DETAIL_MAX, EVENT_TYPES, IDEMPOTENCY_KEY_MAX } from "./automation";
import { todayUtc } from "./lib/dates";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verify } from "./lib/signing";

const http = httpRouter();

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/** Single generic body for every auth failure so callers learn nothing about which check failed. */
const unauthorized = () => json({ error: "Unauthorized" }, 401);

/**
 * Reads the raw body, then verifies the HMAC signature over `timestamp.rawBody`.
 * Returns the raw body on success, or a Response to return immediately.
 * Fails closed when LENDLOOP_WEBHOOK_SECRET is unset.
 */
async function authenticate(request: Request): Promise<{ rawBody: string } | { error: Response }> {
  const secret = process.env.LENDLOOP_WEBHOOK_SECRET;
  if (!secret) return { error: json({ error: "Server misconfigured" }, 500) };
  const rawBody = await request.text();
  const timestampHeader = request.headers.get(TIMESTAMP_HEADER) ?? "";
  const signature = request.headers.get(SIGNATURE_HEADER) ?? "";
  // Strict: exactly 10 digits of Unix seconds (rejects "123abc", floats, padding).
  if (!/^\d{10}$/.test(timestampHeader)) return { error: unauthorized() };
  const ok = await verify({
    secret,
    timestamp: Number(timestampHeader),
    rawBody,
    signature,
    now: Math.floor(Date.now() / 1000),
  });
  return ok ? { rawBody } : { error: unauthorized() };
}

http.route({
  path: "/overdue-loans",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const auth = await authenticate(request);
    if ("error" in auth) return auth.error;
    const loans = await ctx.runQuery(internal.automation.overdueLoans, { today: todayUtc() });
    return json({ loans }, 200);
  }),
});

type EventBody = {
  idempotencyKey: string;
  type: (typeof EVENT_TYPES)[number];
  requestId?: string;
  detail?: string;
};

/** Strict body validation: exact known keys, bounded strings. Returns null when invalid. */
function parseEventBody(raw: string): EventBody | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
  const o = data as Record<string, unknown>;
  const allowed = new Set(["idempotencyKey", "type", "requestId", "detail"]);
  if (Object.keys(o).some((k) => !allowed.has(k))) return null;
  const { idempotencyKey, type, requestId, detail } = o;
  if (typeof idempotencyKey !== "string" || idempotencyKey.length < 1 || idempotencyKey.length > IDEMPOTENCY_KEY_MAX) return null;
  if (typeof type !== "string" || !(EVENT_TYPES as readonly string[]).includes(type)) return null;
  if (requestId !== undefined && typeof requestId !== "string") return null;
  if (detail !== undefined && (typeof detail !== "string" || detail.length > DETAIL_MAX)) return null;
  return { idempotencyKey, type: type as EventBody["type"], requestId, detail };
}

async function record(ctx: ActionCtx, body: EventBody): Promise<Response> {
  try {
    const status = await ctx.runMutation(internal.automation.recordEvent, body);
    return status === "created" ? json({ status: "created" }, 201) : json({ status: "duplicate" }, 200);
  } catch (e) {
    // Only validation failures (e.g. malformed requestId) map to 400; others propagate as 500.
    if (e instanceof ConvexError && (e.data as { code?: string } | undefined)?.code === "INVALID") {
      return json({ error: "Invalid request body" }, 400);
    }
    throw e;
  }
}

http.route({
  path: "/automation-events",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const auth = await authenticate(request);
    if ("error" in auth) return auth.error;
    const body = parseEventBody(auth.rawBody);
    if (!body) return json({ error: "Invalid request body" }, 400);
    return await record(ctx, body);
  }),
});

export default http;
