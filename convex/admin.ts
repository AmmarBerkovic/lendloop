import { v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { requireAdmin } from "./lib/auth";
import { fail } from "./lib/errors";
import { normalizeEmail } from "./lib/people";
import { toViews } from "./requests";
import { retireTool } from "./tools";

/**
 * First-admin bootstrap, run from the CLI only:
 *   npx convex run admin:promote '{"email": "you@example.com"}'
 * Internal, so it is not callable from any client.
 */
export const promote = internalMutation({
  args: { email: v.string() },
  handler: async (ctx, { email }) => {
    const matches = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", normalizeEmail(email)))
      .take(2);
    if (matches.length === 0) fail("NOT_FOUND", `No user with email ${email}. Sign in once first.`);
    if (matches.length > 1) fail("CONFLICT", `Multiple users share email ${email}; refusing to promote.`);
    const user = matches[0];
    await ctx.db.patch(user._id, { role: "admin" });
  },
});

export const listUsers = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const users = await ctx.db.query("users").collect();
    return users.map((u) => ({
      _id: u._id,
      name: u.name,
      email: u.email,
      role: u.role,
      trustedLender: u.trustedLender,
    }));
  },
});

export const setTrustedLender = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  handler: async (ctx, { userId, trusted }) => {
    await requireAdmin(ctx);
    const user = await ctx.db.get(userId);
    if (!user) fail("NOT_FOUND", "User not found.");
    await ctx.db.patch(userId, { trustedLender: trusted });
  },
});

/**
 * Moderation: remove any tool. Pending requests and approved loans that have not
 * started are declined (borrowers notified); started loans remain returnable.
 */
export const removeTool = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    await requireAdmin(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool || tool.removedAt !== undefined) fail("NOT_FOUND", "Tool not found.");
    await retireTool(ctx, toolId);
  },
});

/** Every loan request on the board, with party display names (never emails). */
export const listAllLoans = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const rows = await ctx.db.query("borrowRequests").collect();
    const views = await toViews(ctx, rows, "owner");
    const byId = new Map<string, Doc<"borrowRequests">>(rows.map((r) => [r._id, r]));
    const names = new Map<string, string>();
    const nameOf = async (id: Doc<"borrowRequests">["ownerId"]) => {
      if (!names.has(id)) names.set(id, (await ctx.db.get(id))?.name || "A neighbor");
      return names.get(id)!;
    };
    const out = [];
    for (const view of views) {
      const r = byId.get(view._id)!;
      out.push({ ...view, ownerName: await nameOf(r.ownerId), borrowerName: await nameOf(r.borrowerId) });
    }
    return out;
  },
});

/** Failed outbox deliveries and failed n8n workflows. Never exposes outbox payloads. */
export const failedAutomations = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const failed = await ctx.db
      .query("outbox")
      .withIndex("by_status", (q) => q.eq("status", "failed"))
      .collect();
    const events = await ctx.db
      .query("automationEvents")
      .withIndex("by_type", (q) => q.eq("type", "workflow_failed"))
      .collect();
    const rows = [
      ...failed.map((o) => ({
        source: "outbox" as const,
        id: o._id as string,
        requestId: o.requestId,
        message: o.lastError ?? `Delivery of ${o.kind} failed after ${o.attempts} attempts`,
        at: o.failedAt ?? o._creationTime,
      })),
      ...events.map((e) => ({
          source: "workflow" as const,
          id: e._id as string,
          requestId: e.requestId,
          message: e.detail ?? "Workflow failed",
          at: e.occurredAt,
        })),
    ];
    return rows.sort((a, b) => b.at - a.at);
  },
});
