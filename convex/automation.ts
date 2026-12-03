import { v } from "convex/values";
import { internalMutation, internalQuery, query } from "./_generated/server";
import { requireRequestParty, requireUser } from "./lib/auth";
import { fail } from "./lib/errors";
import { firstName } from "./lib/people";

export const EVENT_TYPES = ["notification_sent", "reminder_sent", "workflow_failed"] as const;
export const IDEMPOTENCY_KEY_MAX = 200;
export const DETAIL_MAX = 500;

const eventType = v.union(
  v.literal("notification_sent"),
  v.literal("reminder_sent"),
  v.literal("workflow_failed"),
);

/**
 * Approved loans past their end date that have not been reminded today.
 * Returns exactly the fields the reminder email needs (data minimization).
 * Internal: only reachable through the signed /overdue-loans endpoint.
 */
export const overdueLoans = internalQuery({
  args: { today: v.string() },
  handler: async (ctx, { today }) => {
    const overdue = await ctx.db
      .query("borrowRequests")
      .withIndex("by_status_endDate", (q) => q.eq("status", "approved").lt("endDate", today))
      .collect();
    const out = [];
    for (const r of overdue) {
      const reminded = await ctx.db
        .query("automationEvents")
        .withIndex("by_idempotencyKey", (q) => q.eq("idempotencyKey", `reminder:${r._id}:${today}`))
        .first();
      if (reminded) continue;
      const [borrower, tool] = await Promise.all([ctx.db.get(r.borrowerId), ctx.db.get(r.toolId)]);
      if (!borrower || !tool) continue;
      out.push({
        requestId: r._id,
        borrowerEmail: borrower.email,
        borrowerFirstName: firstName(borrower),
        toolName: tool.name,
        endDate: r.endDate,
      });
    }
    return out;
  },
});

/**
 * Idempotent write-back from n8n. The by_idempotencyKey lookup and the insert
 * share one serializable transaction, so concurrent retries yield one row.
 * Internal: only reachable through the signed /automation-events endpoint.
 */
export const recordEvent = internalMutation({
  args: {
    idempotencyKey: v.string(),
    type: eventType,
    requestId: v.optional(v.string()),
    detail: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<"created" | "duplicate"> => {
    if (args.idempotencyKey.length === 0 || args.idempotencyKey.length > IDEMPOTENCY_KEY_MAX) {
      fail("INVALID", "Invalid idempotencyKey.");
    }
    if (args.detail !== undefined && args.detail.length > DETAIL_MAX) fail("INVALID", "Detail too long.");
    let requestId = undefined;
    if (args.requestId !== undefined) {
      requestId = ctx.db.normalizeId("borrowRequests", args.requestId) ?? undefined;
      if (!requestId) fail("INVALID", "Invalid requestId.");
    }
    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_idempotencyKey", (q) => q.eq("idempotencyKey", args.idempotencyKey))
      .first();
    if (existing) return "duplicate";
    await ctx.db.insert("automationEvents", {
      idempotencyKey: args.idempotencyKey,
      type: args.type,
      occurredAt: Date.now(),
      ...(requestId && { requestId }),
      ...(args.detail !== undefined && { detail: args.detail }),
    });
    return "created";
  },
});

/** Activity feed for one request. Parties and admins (read-only) only. Newest first. */
export const activityFor = query({
  args: { requestId: v.id("borrowRequests") },
  handler: async (ctx, { requestId }) => {
    const user = await requireUser(ctx);
    if (user.role === "admin") {
      if (!(await ctx.db.get(requestId))) fail("NOT_FOUND", "Request not found.");
    } else {
      await requireRequestParty(ctx, requestId);
    }
    const events = await ctx.db
      .query("automationEvents")
      .withIndex("by_request", (q) => q.eq("requestId", requestId))
      .collect();
    return events
      .sort((a, b) => b.occurredAt - a.occurredAt)
      .map((e) => ({
        type: e.type,
        occurredAt: e.occurredAt,
        ...(e.detail !== undefined && { detail: e.detail }),
      }));
  },
});
