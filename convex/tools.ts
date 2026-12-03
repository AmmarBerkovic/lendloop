import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { getCurrentUser, requireToolOwner, requireUser } from "./lib/auth";
import { todayUtc } from "./lib/dates";
import { fail } from "./lib/errors";
import { notifyRequest } from "./outbox";
import { CATEGORIES, DESCRIPTION_MAX, NAME_MAX, cleanText } from "./lib/validation";

const conditionValidator = v.union(
  v.literal("new"),
  v.literal("good"),
  v.literal("fair"),
  v.literal("worn"),
);

const toolFields = {
  name: v.string(),
  category: v.string(),
  condition: conditionValidator,
  description: v.string(),
};

type ToolInput = {
  name: string;
  category: string;
  condition: Doc<"tools">["condition"];
  description: string;
};

function validateToolInput(input: ToolInput): ToolInput {
  if (!(CATEGORIES as readonly string[]).includes(input.category)) {
    fail("INVALID", "Unknown category.");
  }
  return {
    name: cleanText(input.name, { field: "Name", min: 1, max: NAME_MAX }),
    category: input.category,
    condition: input.condition,
    description: cleanText(input.description, {
      field: "Description",
      min: 0,
      max: DESCRIPTION_MAX,
      multiline: true,
    }),
  };
}

/** Approved, un-returned loans of a tool (uses the by_tool_status index). */
export async function activeLoans(ctx: QueryCtx, toolId: Id<"tools">) {
  return await ctx.db
    .query("borrowRequests")
    .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "approved"))
    .collect();
}

/**
 * Available = not removed and no approved, un-returned loan that has started.
 * An overdue loan that is still out therefore counts as unavailable.
 */
async function isAvailable(ctx: QueryCtx, toolId: Id<"tools">, today: string) {
  const loans = await activeLoans(ctx, toolId);
  return !loans.some((l) => l.startDate <= today);
}

/**
 * Soft-deletes a tool and declines its pending requests and any approved loan that
 * has not started yet, notifying each borrower. Loans already started stay approved
 * so the owner can still mark them returned. Shared with admin.removeTool (owner
 * removal is blocked earlier while any approved loan exists).
 */
export async function retireTool(ctx: MutationCtx, toolId: Id<"tools">): Promise<void> {
  const now = Date.now();
  const today = todayUtc();
  await ctx.db.patch(toolId, { removedAt: now });
  const pending = await ctx.db
    .query("borrowRequests")
    .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "pending"))
    .collect();
  const upcoming = (await activeLoans(ctx, toolId)).filter((l) => l.startDate > today);
  for (const request of [...pending, ...upcoming]) {
    await ctx.db.patch(request._id, { status: "declined", decidedAt: now });
    await notifyRequest(ctx, request, "request_declined");
  }
}

/** Public landing page: available tools as exactly { name, category }. No auth. */
export const listPublic = query({
  args: {},
  handler: async (ctx) => {
    const tools = await ctx.db.query("tools").collect();
    const today = todayUtc();
    const rows: { name: string; category: string }[] = [];
    for (const tool of tools) {
      if (tool.removedAt !== undefined) continue;
      if (!(await isAvailable(ctx, tool._id, today))) continue;
      rows.push({ name: tool.name, category: tool.category });
    }
    return rows;
  },
});

export const browse = query({
  args: { category: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    const category = args.category;
    const tools =
      category === undefined
        ? await ctx.db.query("tools").collect()
        : await ctx.db
            .query("tools")
            .withIndex("by_category", (q) => q.eq("category", category))
            .collect();
    const today = todayUtc();
    const owners = new Map<Id<"users">, Doc<"users"> | null>();
    const cards = [];
    for (const tool of tools) {
      if (tool.removedAt !== undefined) continue;
      if (!owners.has(tool.ownerId)) owners.set(tool.ownerId, await ctx.db.get(tool.ownerId));
      const owner = owners.get(tool.ownerId);
      cards.push({
        _id: tool._id,
        name: tool.name,
        category: tool.category,
        condition: tool.condition,
        description: tool.description,
        available: await isAvailable(ctx, tool._id, today),
        // Display name only; email is never exposed to other users.
        ownerName: owner?.name || "A neighbor",
        ownerTrusted: owner?.trustedLender ?? false,
        isMine: tool.ownerId === me._id,
      });
    }
    return cards;
  },
});

export const mine = query({
  args: {},
  handler: async (ctx) => {
    const me = await getCurrentUser(ctx);
    if (!me) fail("UNAUTHENTICATED", "Please sign in.");
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", me._id))
      .collect();
    const today = todayUtc();
    const result = [];
    for (const tool of tools) {
      if (tool.removedAt !== undefined) continue;
      const loans = await activeLoans(ctx, tool._id);
      result.push({
        ...tool,
        available: !loans.some((l) => l.startDate <= today),
        // Any approved, un-returned loan (even a future one) blocks tools.remove.
        hasActiveLoan: loans.length > 0,
      });
    }
    return result;
  },
});

export const create = mutation({
  args: toolFields,
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const input = validateToolInput(args);
    return await ctx.db.insert("tools", { ownerId: user._id, ...input, createdAt: Date.now() });
  },
});

export const update = mutation({
  args: { toolId: v.id("tools"), ...toolFields },
  handler: async (ctx, { toolId, ...fields }) => {
    await requireToolOwner(ctx, toolId);
    await ctx.db.patch(toolId, validateToolInput(fields));
  },
});

export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    await requireToolOwner(ctx, toolId);
    if ((await activeLoans(ctx, toolId)).length > 0) {
      fail("CONFLICT", "This tool has an approved loan. Mark it returned before removing it.");
    }
    await retireTool(ctx, toolId);
  },
});
