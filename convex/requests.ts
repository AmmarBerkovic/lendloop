import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireRequestParty, requireUser } from "./lib/auth";
import { daysInclusive, isIsoDate, rangesOverlap, todayUtc } from "./lib/dates";
import { fail } from "./lib/errors";
import { MAX_LOAN_DAYS } from "./lib/validation";
import type { NotificationEvent } from "./lib/notification";
import { notifyRequest } from "./outbox";
import { activeLoans } from "./tools";

type Status = Doc<"borrowRequests">["status"];

const EVENT_FOR: Record<Status, NotificationEvent> = {
  pending: "request_created",
  approved: "request_approved",
  declined: "request_declined",
  cancelled: "request_cancelled",
  returned: "request_returned",
};

/**
 * Single place where a request changes status. Enforces the allowed `from`
 * state (CONFLICT naming the current status otherwise) and stamps timestamps.
 * Also enqueues the matching notification (same transaction as the change).
 */
async function transition(
  ctx: MutationCtx,
  request: Doc<"borrowRequests">,
  from: Status,
  to: Status,
): Promise<void> {
  if (request.status !== from) {
    fail("CONFLICT", `This request is ${request.status}, so it cannot be ${to}.`);
  }
  const now = Date.now();
  await ctx.db.patch(request._id, {
    status: to,
    ...(to === "approved" || to === "declined" ? { decidedAt: now } : {}),
    ...(to === "returned" ? { returnedAt: now } : {}),
  });
  await notifyRequest(ctx, request, EVENT_FOR[to]);
}

export const create = mutation({
  args: { toolId: v.id("tools"), startDate: v.string(), endDate: v.string() },
  handler: async (ctx, { toolId, startDate, endDate }) => {
    const user = await requireUser(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool || tool.removedAt !== undefined) fail("NOT_FOUND", "Tool not found.");
    if (tool.ownerId === user._id) fail("FORBIDDEN", "You cannot borrow your own tool.");

    if (!isIsoDate(startDate) || !isIsoDate(endDate)) {
      fail("INVALID", "Dates must be valid YYYY-MM-DD dates.");
    }
    if (startDate < todayUtc()) fail("INVALID", "Start date cannot be in the past.");
    if (endDate < startDate) fail("INVALID", "End date cannot be before the start date.");
    if (daysInclusive(startDate, endDate) > MAX_LOAN_DAYS) {
      fail("INVALID", `A loan can last at most ${MAX_LOAN_DAYS} days.`);
    }

    // Double-submit / duplicate guard: same borrower, same tool, overlapping live request.
    for (const status of ["pending", "approved"] as const) {
      const existing = await ctx.db
        .query("borrowRequests")
        .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", status))
        .collect();
      if (
        existing.some(
          (r) =>
            r.borrowerId === user._id && rangesOverlap(r.startDate, r.endDate, startDate, endDate),
        )
      ) {
        fail("CONFLICT", "You already have a request for this tool that overlaps these dates.");
      }
    }

    const requestId = await ctx.db.insert("borrowRequests", {
      toolId,
      borrowerId: user._id,
      ownerId: tool.ownerId,
      startDate,
      endDate,
      status: "pending",
      createdAt: Date.now(),
    });
    const created = await ctx.db.get(requestId);
    if (created) await notifyRequest(ctx, created, "request_created");
    return requestId;
  },
});

export const cancel = mutation({
  args: { requestId: v.id("borrowRequests") },
  handler: async (ctx, { requestId }) => {
    const { request, isBorrower } = await requireRequestParty(ctx, requestId);
    if (!isBorrower) fail("FORBIDDEN", "Only the borrower can cancel a request.");
    await transition(ctx, request, "pending", "cancelled");
  },
});

/** Owner-only guard shared by approve / decline / markReturned. */
async function requireRequestOwner(ctx: QueryCtx, requestId: Id<"borrowRequests">) {
  const party = await requireRequestParty(ctx, requestId);
  if (!party.isOwner) fail("FORBIDDEN", "Only the tool owner can do this.");
  return party.request;
}

export const approve = mutation({
  args: { requestId: v.id("borrowRequests") },
  handler: async (ctx, { requestId }) => {
    const request = await requireRequestOwner(ctx, requestId);
    if (request.status !== "pending") {
      fail("CONFLICT", `This request is ${request.status}, so it cannot be approved.`);
    }
    // Approving after the start date is fine (late decision); after the end date it
    // would create a loan that is overdue before the tool ever changed hands.
    if (request.endDate < todayUtc()) {
      fail("CONFLICT", "These dates have passed. Decline the request instead.");
    }
    const tool = await ctx.db.get(request.toolId);
    if (!tool || tool.removedAt !== undefined) fail("NOT_FOUND", "Tool not found.");
    const loans = await activeLoans(ctx, request.toolId);
    if (loans.some((l) => rangesOverlap(l.startDate, l.endDate, request.startDate, request.endDate))) {
      fail("CONFLICT", "These dates overlap a loan that is already approved for this tool.");
    }
    await transition(ctx, request, "pending", "approved");
  },
});

export const decline = mutation({
  args: { requestId: v.id("borrowRequests") },
  handler: async (ctx, { requestId }) => {
    const request = await requireRequestOwner(ctx, requestId);
    await transition(ctx, request, "pending", "declined");
  },
});

export const markReturned = mutation({
  args: { requestId: v.id("borrowRequests") },
  handler: async (ctx, { requestId }) => {
    const request = await requireRequestOwner(ctx, requestId);
    await transition(ctx, request, "approved", "returned");
  },
});

export async function toViews(
  ctx: QueryCtx,
  requests: Doc<"borrowRequests">[],
  counterpart: "owner" | "borrower",
) {
  const today = todayUtc();
  const sorted = [...requests].sort((a, b) => b.createdAt - a.createdAt);
  const views = [];
  for (const r of sorted) {
    // Soft-deleted tools still resolve: loan history outlives the listing.
    const tool = await ctx.db.get(r.toolId);
    const other = await ctx.db.get(counterpart === "owner" ? r.ownerId : r.borrowerId);
    views.push({
      _id: r._id,
      toolId: r.toolId,
      toolName: tool?.name ?? "Removed tool",
      // Display name only; never the counterpart's email.
      counterpartName: other?.name || "A neighbor",
      startDate: r.startDate,
      endDate: r.endDate,
      status: r.status,
      // Approved and started = the tool is out (matches the availability rule in tools.ts).
      started: r.startDate <= today,
      overdue: r.status === "approved" && r.endDate < today,
      // Pending past its end date: it can no longer be approved, only declined or cancelled.
      expired: r.status === "pending" && r.endDate < today,
      createdAt: r.createdAt,
    });
  }
  return views;
}

/** Requests I made as a borrower. */
export const mine = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const rows = await ctx.db
      .query("borrowRequests")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", me._id))
      .collect();
    return await toViews(ctx, rows, "owner");
  },
});

/** Requests on tools I own. */
export const incoming = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const rows = await ctx.db
      .query("borrowRequests")
      .withIndex("by_owner", (q) => q.eq("ownerId", me._id))
      .collect();
    return await toViews(ctx, rows, "borrower");
  },
});
