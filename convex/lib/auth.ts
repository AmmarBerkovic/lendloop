import type { QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { fail } from "./errors";

/**
 * Looks up the caller's users row, or null when signed out / not yet synced.
 * Matches on identity.subject (the Clerk user id); safe because the app has a
 * single token issuer (Clerk), so subjects cannot collide across issuers.
 */
export async function getCurrentUser(ctx: QueryCtx): Promise<Doc<"users"> | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return await ctx.db
    .query("users")
    .withIndex("by_clerkId", (q) => q.eq("clerkId", identity.subject))
    .unique();
}

export async function requireUser(ctx: QueryCtx): Promise<Doc<"users">> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) fail("NOT_SIGNED_IN");
  const user = await getCurrentUser(ctx);
  if (!user) fail("ACCOUNT_NOT_READY");
  return user;
}

export async function requireAdmin(ctx: QueryCtx): Promise<Doc<"users">> {
  const user = await requireUser(ctx);
  if (user.role !== "admin") fail("NOT_ADMIN");
  return user;
}

/** Caller must own the (non-removed) tool. Admins get no implicit pass. */
export async function requireToolOwner(
  ctx: QueryCtx,
  toolId: Id<"tools">,
): Promise<{ user: Doc<"users">; tool: Doc<"tools"> }> {
  const user = await requireUser(ctx);
  const tool = await ctx.db.get(toolId);
  if (!tool || tool.removedAt !== undefined) fail("TOOL_NOT_FOUND");
  if (tool.ownerId !== user._id) fail("NOT_TOOL_OWNER");
  return { user, tool };
}

/**
 * Caller must be the borrower or the tool owner of the request. Admin does NOT
 * pass automatically: admin read access (all-loans view) is granted explicitly
 * by the queries that need it, and an admin never acts on behalf of a party.
 */
export async function requireRequestParty(
  ctx: QueryCtx,
  requestId: Id<"borrowRequests">,
): Promise<{
  user: Doc<"users">;
  request: Doc<"borrowRequests">;
  isOwner: boolean;
  isBorrower: boolean;
}> {
  const user = await requireUser(ctx);
  const request = await ctx.db.get(requestId);
  if (!request) fail("REQUEST_NOT_FOUND");
  const isOwner = request.ownerId === user._id;
  const isBorrower = request.borrowerId === user._id;
  if (!isOwner && !isBorrower) fail("NOT_REQUEST_PARTY");
  return { user, request, isOwner, isBorrower };
}
