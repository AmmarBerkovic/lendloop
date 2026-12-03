import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import type { NotificationEvent, NotificationPayload } from "./lib/notification";
import { firstName } from "./lib/people";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, sign } from "./lib/signing";

/** Delay before retry n (1-based): 10 s, 30 s, 2 min, 10 min. */
export const RETRY_DELAYS_MS = [10_000, 30_000, 120_000, 600_000];
/** Total HTTP attempts before a row is marked failed. */
export const MAX_ATTEMPTS = RETRY_DELAYS_MS.length + 1;
const FETCH_TIMEOUT_MS = 10_000;
const ERROR_MAX = 200;

/** Inserts a pending outbox row (same transaction as the state change) and schedules delivery. */
export async function enqueue(
  ctx: MutationCtx,
  payload: NotificationPayload,
): Promise<Id<"outbox">> {
  const outboxId = await ctx.db.insert("outbox", {
    kind: payload.event,
    payload,
    status: "pending",
    attempts: 0,
    nextAttemptAt: Date.now(),
    requestId: payload.requestId as Id<"borrowRequests">,
  });
  await ctx.scheduler.runAfter(0, internal.outbox.deliver, { outboxId });
  return outboxId;
}

/**
 * Builds and enqueues the notification for a request event. Recipients (spec 9.1):
 * created/cancelled -> owner; approved/declined/returned -> borrower.
 */
export async function notifyRequest(
  ctx: MutationCtx,
  request: Doc<"borrowRequests">,
  event: NotificationEvent,
): Promise<void> {
  const toOwner = event === "request_created" || event === "request_cancelled";
  const recipient = await ctx.db.get(toOwner ? request.ownerId : request.borrowerId);
  const tool = await ctx.db.get(request.toolId);
  if (!recipient || !tool) return;
  await enqueue(ctx, {
    requestId: request._id,
    event,
    toolName: tool.name,
    recipientEmail: recipient.email,
    recipientFirstName: firstName(recipient),
    startDate: request.startDate,
    endDate: request.endDate,
  });
}

export const get = internalQuery({
  args: { outboxId: v.id("outbox") },
  handler: async (ctx, { outboxId }) => await ctx.db.get(outboxId),
});

/**
 * Records one HTTP attempt. Only pending rows are touched, so a duplicate run
 * cannot resurrect or double-count a finished row.
 */
export const markAttempt = internalMutation({
  args: { outboxId: v.id("outbox"), ok: v.boolean(), error: v.optional(v.string()) },
  handler: async (ctx, { outboxId, ok, error }): Promise<{ retryInMs: number | null }> => {
    const row = await ctx.db.get(outboxId);
    if (!row || row.status !== "pending") return { retryInMs: null };
    const attempts = row.attempts + 1;
    if (ok) {
      await ctx.db.patch(outboxId, { status: "sent", attempts, lastError: undefined });
      return { retryInMs: null };
    }
    const lastError = (error ?? "Delivery failed").slice(0, ERROR_MAX);
    if (attempts >= MAX_ATTEMPTS) {
      await ctx.db.patch(outboxId, { status: "failed", attempts, lastError, failedAt: Date.now() });
      return { retryInMs: null };
    }
    const retryInMs = RETRY_DELAYS_MS[attempts - 1];
    await ctx.db.patch(outboxId, { attempts, lastError, nextAttemptAt: Date.now() + retryInMs });
    return { retryInMs };
  },
});

export const deliver = internalAction({
  args: { outboxId: v.id("outbox") },
  handler: async (ctx, { outboxId }) => {
    const row = await ctx.runQuery(internal.outbox.get, { outboxId });
    if (!row || row.status !== "pending") return; // already handled

    let ok = false;
    let error: string | undefined;
    const url = process.env.N8N_WEBHOOK_URL;
    const secret = process.env.LENDLOOP_WEBHOOK_SECRET;
    if (!url || !secret) {
      error = "N8N_WEBHOOK_URL or LENDLOOP_WEBHOOK_SECRET is not configured";
    } else {
      try {
        const body = JSON.stringify({ ...row.payload, eventId: row._id });
        const timestamp = Math.floor(Date.now() / 1000);
        const res = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            [TIMESTAMP_HEADER]: String(timestamp),
            [SIGNATURE_HEADER]: await sign(secret, timestamp, body),
          },
          body,
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        ok = res.ok;
        // Status code only: response bodies may echo PII.
        if (!ok) error = `n8n responded with HTTP ${res.status}`;
      } catch (e) {
        error = `Request to n8n failed: ${e instanceof Error ? e.name : "error"}`;
      }
    }

    const { retryInMs } = await ctx.runMutation(internal.outbox.markAttempt, {
      outboxId,
      ok,
      error,
    });
    if (retryInMs !== null) {
      await ctx.scheduler.runAfter(retryInMs, internal.outbox.deliver, { outboxId });
    }
  },
});
