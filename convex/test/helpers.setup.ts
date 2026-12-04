// NOTE: the double extension (.setup.ts) makes `convex dev` skip this file; it uses
// import.meta.glob (Vite-only), which the Convex bundler cannot analyze.
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import schema from "../schema";
import type { Id } from "../_generated/dataModel";
import { parseAppError, type ErrorReason } from "../lib/errors";

// Load every Convex module (not test files) so convex-test can run functions.
const modules = import.meta.glob(["../**/*.ts", "!../**/*.test.ts", "!../test/**"]);

export type TestConvex = ReturnType<typeof makeT>;

export function makeT() {
  return convexTest(schema, modules);
}

export function asUser(
  t: TestConvex,
  identity: { subject: string; email?: string; name?: string },
) {
  return t.withIdentity({
    subject: identity.subject,
    tokenIdentifier: `https://test.clerk.dev|${identity.subject}`,
    issuer: "https://test.clerk.dev",
    ...(identity.email !== undefined && { email: identity.email }),
    ...(identity.name !== undefined && { name: identity.name }),
  });
}

let seedCounter = 0;

/** Inserts a user row directly (bypasses users.store). */
export async function seedUser(
  t: TestConvex,
  overrides: Partial<{
    clerkId: string;
    email: string;
    name: string;
    role: "user" | "admin";
    trustedLender: boolean;
  }> = {},
): Promise<Id<"users">> {
  const n = ++seedCounter;
  return await t.run((ctx) =>
    ctx.db.insert("users", {
      clerkId: `user_${n}`,
      email: `user${n}@example.com`,
      name: `User ${n}`,
      role: "user",
      trustedLender: false,
      ...overrides,
    }),
  );
}

/** Asserts a promise rejects with the catalog error for `reason` (convex/lib/errors.ts). */
export async function expectError(promise: Promise<unknown>, reason: ErrorReason) {
  let thrown: unknown;
  try {
    await promise;
  } catch (e) {
    thrown = e;
  }
  const actual = parseAppError(thrown)?.reason;
  if (actual !== reason) {
    throw new Error(`Expected error ${reason}, got ${actual ?? String(thrown)}`);
  }
}
