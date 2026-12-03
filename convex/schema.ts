import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { notificationPayload } from "./lib/notification";

export default defineSchema({
  users: defineTable({
    clerkId: v.string(),
    email: v.string(),
    name: v.string(),
    // Source of truth for RBAC. Only changed server-side (admin.promote, Task 7).
    role: v.union(v.literal("user"), v.literal("admin")),
    trustedLender: v.boolean(),
  })
    .index("by_clerkId", ["clerkId"])
    .index("by_email", ["email"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    // Validated against the CATEGORIES list in the tools mutations.
    category: v.string(),
    condition: v.union(
      v.literal("new"),
      v.literal("good"),
      v.literal("fair"),
      v.literal("worn"),
    ),
    description: v.string(),
    createdAt: v.number(),
    // Soft delete so loan history stays intact.
    removedAt: v.optional(v.number()),
  })
    .index("by_owner", ["ownerId"])
    .index("by_category", ["category"]),

  // One table models the request -> loan lifecycle.
  borrowRequests: defineTable({
    toolId: v.id("tools"),
    borrowerId: v.id("users"),
    // Denormalized for indexed queries and authorization.
    ownerId: v.id("users"),
    // ISO dates (YYYY-MM-DD, UTC).
    startDate: v.string(),
    endDate: v.string(),
    status: v.union(
      v.literal("pending"),
      v.literal("approved"),
      v.literal("declined"),
      v.literal("cancelled"),
      v.literal("returned"),
    ),
    createdAt: v.number(),
    decidedAt: v.optional(v.number()),
    returnedAt: v.optional(v.number()),
  })
    .index("by_tool_status", ["toolId", "status"])
    .index("by_borrower", ["borrowerId"])
    .index("by_owner", ["ownerId"])
    .index("by_status_endDate", ["status", "endDate"]),

  // Transactional outbox: Convex -> n8n delivery with retries.
  outbox: defineTable({
    kind: v.string(),
    payload: notificationPayload,
    status: v.union(v.literal("pending"), v.literal("sent"), v.literal("failed")),
    attempts: v.number(),
    nextAttemptAt: v.number(),
    lastError: v.optional(v.string()),
    // Set when the final attempt fails; shown in the admin view.
    failedAt: v.optional(v.number()),
    requestId: v.id("borrowRequests"),
  }).index("by_status", ["status", "nextAttemptAt"]),

  automationEvents: defineTable({
    // Optional: workflow failure events may not relate to a request.
    requestId: v.optional(v.id("borrowRequests")),
    type: v.union(
      v.literal("notification_sent"),
      v.literal("reminder_sent"),
      v.literal("workflow_failed"),
    ),
    idempotencyKey: v.string(),
    occurredAt: v.number(),
    detail: v.optional(v.string()),
  })
    .index("by_idempotencyKey", ["idempotencyKey"])
    .index("by_request", ["requestId"])
    .index("by_type", ["type"]),
});
