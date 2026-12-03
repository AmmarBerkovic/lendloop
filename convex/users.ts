import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { getCurrentUser } from "./lib/auth";
import { fail } from "./lib/errors";
import { normalizeEmail } from "./lib/people";

/**
 * Upserts the caller's users row from their verified Clerk identity. Takes no
 * arguments, so a client cannot set role/trustedLender; existing rows only get
 * email/name refreshed. An identity without an email is rejected (INVALID)
 * because email is the key for admin promotion and notifications.
 */
export const store = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) fail("UNAUTHENTICATED", "Please sign in.");
    const email = identity.email ? normalizeEmail(identity.email) : "";
    if (!email) fail("INVALID", "Your account has no email address.");
    const name = identity.name?.trim() || email.split("@")[0] || email;

    const existing = await ctx.db
      .query("users")
      .withIndex("by_clerkId", (q) => q.eq("clerkId", identity.subject))
      .unique();
    if (existing) {
      if (existing.email !== email || existing.name !== name) {
        await ctx.db.patch(existing._id, { email, name });
      }
      return existing._id;
    }
    return await ctx.db.insert("users", {
      clerkId: identity.subject,
      email,
      name,
      role: "user",
      trustedLender: false,
    });
  },
});

export const me = query({
  args: {},
  returns: v.union(
    v.null(),
    v.object({
      _id: v.id("users"),
      name: v.string(),
      role: v.union(v.literal("user"), v.literal("admin")),
      trustedLender: v.boolean(),
    }),
  ),
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    return { _id: user._id, name: user.name, role: user.role, trustedLender: user.trustedLender };
  },
});
