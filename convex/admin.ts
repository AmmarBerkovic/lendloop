import { v } from "convex/values";
import { internalMutation, query } from "./_generated/server";
import { requireAdmin } from "./lib/auth";
import { fail } from "./lib/errors";

/**
 * First-admin bootstrap, run from the CLI only:
 *   npx convex run admin:promote '{"email": "you@example.com"}'
 * Internal, so it is not callable from any client.
 */
export const promote = internalMutation({
  args: { email: v.string() },
  handler: async (ctx, { email }) => {
    const user = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", email.trim()))
      .first();
    if (!user) fail("NOT_FOUND", `No user with email ${email}. Sign in once first.`);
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
