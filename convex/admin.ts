import { v } from "convex/values";
import { internalMutation, query } from "./_generated/server";
import { requireAdmin } from "./lib/auth";
import { fail } from "./lib/errors";
import { normalizeEmail } from "./lib/people";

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
