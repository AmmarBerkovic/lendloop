import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { addDays, todayUtc } from "./lib/dates";
import { asUser, expectError, makeT, seedUser } from "./test/helpers.setup";

async function setup() {
  const t = makeT();
  const adminId = await seedUser(t, { clerkId: "admin", name: "Ada Admin", role: "admin" });
  const ownerId = await seedUser(t, { clerkId: "owner", name: "Olive Owner", email: "olive@example.com" });
  const borrowerId = await seedUser(t, { clerkId: "borrower", name: "Bob Borrower", email: "bob@example.com" });
  const toolId = await t.run((ctx) =>
    ctx.db.insert("tools", {
      ownerId,
      name: "Drill",
      category: "Power tools",
      condition: "good",
      description: "",
      createdAt: Date.now(),
    }),
  );
  return {
    t,
    adminId,
    ownerId,
    borrowerId,
    toolId,
    admin: asUser(t, { subject: "admin" }),
    owner: asUser(t, { subject: "owner" }),
    borrower: asUser(t, { subject: "borrower" }),
  };
}

async function seedApprovedLoan(s: Awaited<ReturnType<typeof setup>>) {
  return await s.t.run((ctx) =>
    ctx.db.insert("borrowRequests", {
      toolId: s.toolId,
      borrowerId: s.borrowerId,
      ownerId: s.ownerId,
      startDate: todayUtc(),
      endDate: addDays(todayUtc(), 3),
      status: "approved",
      createdAt: Date.now(),
    }),
  );
}

describe("admin authorization", () => {
  it("every admin function rejects regular users with NOT_ADMIN and signed-out with NOT_SIGNED_IN", async () => {
    const s = await setup();
    const calls = [
      (c: ReturnType<typeof asUser>) => c.query(api.admin.listUsers, {}),
      (c: ReturnType<typeof asUser>) => c.query(api.admin.listAllLoans, {}),
      (c: ReturnType<typeof asUser>) => c.query(api.admin.failedAutomations, {}),
      (c: ReturnType<typeof asUser>) => c.mutation(api.admin.setTrustedLender, { userId: s.ownerId, trusted: true }),
      (c: ReturnType<typeof asUser>) => c.mutation(api.admin.removeTool, { toolId: s.toolId }),
    ];
    for (const call of calls) {
      await expectError(call(s.owner), "NOT_ADMIN");
      await expectError(call(s.t), "NOT_SIGNED_IN");
    }
    // Nothing changed.
    const tool = await s.t.run((ctx) => ctx.db.get(s.toolId));
    expect(tool?.removedAt).toBeUndefined();
  });
});

describe("admin.setTrustedLender", () => {
  it("shows trusted badge in browse", async () => {
    const s = await setup();
    await s.admin.mutation(api.admin.setTrustedLender, { userId: s.ownerId, trusted: true });
    const rows = await s.borrower.query(api.tools.browse, {});
    expect(rows.find((r) => r._id === s.toolId)?.ownerTrusted).toBe(true);
    await s.admin.mutation(api.admin.setTrustedLender, { userId: s.ownerId, trusted: false });
    const after = await s.borrower.query(api.tools.browse, {});
    expect(after.find((r) => r._id === s.toolId)?.ownerTrusted).toBe(false);
  });

  it("unknown user is USER_NOT_FOUND", async () => {
    const s = await setup();
    const ghost = await s.t.run(async (ctx) => {
      const id = await ctx.db.insert("users", {
        clerkId: "ghost",
        email: "g@example.com",
        name: "Ghost",
        role: "user",
        trustedLender: false,
      });
      await ctx.db.delete(id);
      return id;
    });
    await expectError(s.admin.mutation(api.admin.setTrustedLender, { userId: ghost, trusted: true }), "USER_NOT_FOUND");
  });
});

describe("admin.removeTool", () => {
  it("hides the tool and keeps its loans in listAllLoans", async () => {
    const s = await setup();
    await seedApprovedLoan(s);
    await s.admin.mutation(api.admin.removeTool, { toolId: s.toolId });
    const browse = await s.borrower.query(api.tools.browse, {});
    expect(browse.find((r) => r._id === s.toolId)).toBeUndefined();
    const loans = await s.admin.query(api.admin.listAllLoans, {});
    expect(loans).toHaveLength(1);
    expect(loans[0]).toMatchObject({
      toolName: "Drill",
      ownerName: "Olive Owner",
      borrowerName: "Bob Borrower",
      status: "approved",
    });
    expect(JSON.stringify(loans)).not.toContain("@example.com");
  });

  it("an active loan stays returnable after removal", async () => {
    const s = await setup();
    const requestId = await seedApprovedLoan(s);
    await s.admin.mutation(api.admin.removeTool, { toolId: s.toolId });
    await s.owner.mutation(api.requests.markReturned, { requestId });
    const loans = await s.admin.query(api.admin.listAllLoans, {});
    expect(loans[0].status).toBe("returned");
  });

  it("declines pending requests", async () => {
    const s = await setup();
    const requestId = await s.t.run((ctx) =>
      ctx.db.insert("borrowRequests", {
        toolId: s.toolId,
        borrowerId: s.borrowerId,
        ownerId: s.ownerId,
        startDate: todayUtc(),
        endDate: todayUtc(),
        status: "pending",
        createdAt: Date.now(),
      }),
    );
    await s.admin.mutation(api.admin.removeTool, { toolId: s.toolId });
    const req = await s.t.run((ctx) => ctx.db.get(requestId));
    expect(req?.status).toBe("declined");
  });

  it("declines approved loans that have not started and notifies the borrower; started loans stay", async () => {
    const s = await setup();
    const started = await seedApprovedLoan(s);
    const upcoming = await s.t.run((ctx) =>
      ctx.db.insert("borrowRequests", {
        toolId: s.toolId,
        borrowerId: s.borrowerId,
        ownerId: s.ownerId,
        startDate: addDays(todayUtc(), 5),
        endDate: addDays(todayUtc(), 6),
        status: "approved",
        createdAt: Date.now(),
      }),
    );
    await s.admin.mutation(api.admin.removeTool, { toolId: s.toolId });
    expect((await s.t.run((ctx) => ctx.db.get(started)))?.status).toBe("approved");
    const declined = await s.t.run((ctx) => ctx.db.get(upcoming));
    expect(declined?.status).toBe("declined");
    expect(declined?.decidedAt).toBeTypeOf("number");
    const outbox = await s.t.run((ctx) => ctx.db.query("outbox").collect());
    expect(outbox.map((o) => [o.requestId, o.payload.event, o.payload.recipientEmail])).toEqual([
      [upcoming, "request_declined", "bob@example.com"],
    ]);
  });

  it("removing an already-removed tool is TOOL_NOT_FOUND", async () => {
    const s = await setup();
    await s.admin.mutation(api.admin.removeTool, { toolId: s.toolId });
    await expectError(s.admin.mutation(api.admin.removeTool, { toolId: s.toolId }), "TOOL_NOT_FOUND");
  });
});

describe("admin.failedAutomations", () => {
  it("returns failed outbox rows and workflow_failed events without payloads", async () => {
    const s = await setup();
    const requestId = await seedApprovedLoan(s);
    await s.t.run(async (ctx) => {
      await ctx.db.insert("outbox", {
        kind: "request_created",
        payload: {
          requestId,
          event: "request_created",
          toolName: "Drill",
          recipientEmail: "secret-owner@example.com",
          recipientFirstName: "Olive",
          startDate: "2030-01-01",
          endDate: "2030-01-02",
        },
        status: "failed",
        attempts: 5,
        nextAttemptAt: 0,
        lastError: "HTTP 500",
        requestId,
      });
      await ctx.db.insert("outbox", {
        kind: "request_created",
        payload: {
          requestId,
          event: "request_created",
          toolName: "Drill",
          recipientEmail: "pending@example.com",
          recipientFirstName: "Olive",
          startDate: "2030-01-01",
          endDate: "2030-01-02",
        },
        status: "pending",
        attempts: 0,
        nextAttemptAt: 0,
        requestId,
      });
      await ctx.db.insert("automationEvents", {
        type: "workflow_failed",
        idempotencyKey: "wf:1",
        occurredAt: Date.now(),
        detail: "Reminder workflow crashed",
      });
      await ctx.db.insert("automationEvents", {
        type: "reminder_sent",
        requestId,
        idempotencyKey: "reminder:x",
        occurredAt: Date.now(),
      });
    });
    const rows = await s.admin.query(api.admin.failedAutomations, {});
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.source).sort()).toEqual(["outbox", "workflow"]);
    expect(rows.find((r) => r.source === "outbox")?.message).toBe("HTTP 500");
    expect(rows.find((r) => r.source === "workflow")?.message).toBe("Reminder workflow crashed");
    expect(JSON.stringify(rows)).not.toContain("@example.com");
  });
});
