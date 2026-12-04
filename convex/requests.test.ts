import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import { addDays, todayUtc } from "./lib/dates";
import { asUser, expectError, makeT, seedUser } from "./test/helpers.setup";

async function setup() {
  const t = makeT();
  const ownerId = await seedUser(t, { clerkId: "owner", name: "Olive Owner", email: "olive@example.com" });
  const borrowerId = await seedUser(t, { clerkId: "borrower", name: "Bob Borrower", email: "bob@example.com" });
  const strangerId = await seedUser(t, { clerkId: "stranger", name: "Sam Stranger" });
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
    ownerId,
    borrowerId,
    strangerId,
    toolId,
    owner: asUser(t, { subject: "owner" }),
    borrower: asUser(t, { subject: "borrower" }),
    stranger: asUser(t, { subject: "stranger" }),
  };
}

const today = () => todayUtc();

describe("requests.create", () => {
  afterEach(() => vi.useRealTimers());

  it("cannot request own tool", async () => {
    const s = await setup();
    await expectError(
      s.owner.mutation(api.requests.create, { toolId: s.toolId, startDate: today(), endDate: today() }),
      "OWN_TOOL",
    );
  });

  it("rejects a removed tool", async () => {
    const s = await setup();
    await s.t.run((ctx) => ctx.db.patch(s.toolId, { removedAt: Date.now() }));
    await expectError(
      s.borrower.mutation(api.requests.create, { toolId: s.toolId, startDate: today(), endDate: today() }),
      "TOOL_NOT_FOUND",
    );
  });

  it("rejects start date in the past", async () => {
    const s = await setup();
    await expectError(
      s.borrower.mutation(api.requests.create, {
        toolId: s.toolId,
        startDate: addDays(today(), -1),
        endDate: today(),
      }),
      "START_IN_PAST",
    );
  });

  it("rejects malformed dates", async () => {
    const s = await setup();
    await expectError(
      s.borrower.mutation(api.requests.create, { toolId: s.toolId, startDate: "2026-02-30", endDate: "2026-03-01" }),
      "INVALID_DATES",
    );
  });

  it("accepts start date today at 23:59 UTC and at 00:00 UTC", async () => {
    vi.useFakeTimers();
    const s = await setup();
    for (const [time, toolOffset] of [
      ["2030-06-15T00:00:00.000Z", 0],
      ["2030-06-15T23:59:59.000Z", 1],
    ] as const) {
      vi.setSystemTime(new Date(time));
      // distinct tool per iteration so the duplicate rule does not interfere
      const toolId = await s.t.run((ctx) =>
        ctx.db.insert("tools", {
          ownerId: s.ownerId,
          name: `Tool ${toolOffset}`,
          category: "Power tools",
          condition: "good",
          description: "",
          createdAt: Date.now(),
        }),
      );
      const id = await s.borrower.mutation(api.requests.create, {
        toolId,
        startDate: "2030-06-15",
        endDate: "2030-06-15",
      });
      expect(id).toBeTruthy();
    }
    // yesterday is still rejected at 23:59
    await expectError(
      s.borrower.mutation(api.requests.create, {
        toolId: s.toolId,
        startDate: "2030-06-14",
        endDate: "2030-06-15",
      }),
      "START_IN_PAST",
    );
  });

  it("rejects end before start", async () => {
    const s = await setup();
    const start = addDays(today(), 5);
    await expectError(
      s.borrower.mutation(api.requests.create, { toolId: s.toolId, startDate: start, endDate: addDays(start, -1) }),
      "END_BEFORE_START",
    );
  });

  it("rejects 31-day loan, accepts 30-day loan", async () => {
    const s = await setup();
    const start = addDays(today(), 1);
    await expectError(
      s.borrower.mutation(api.requests.create, { toolId: s.toolId, startDate: start, endDate: addDays(start, 30) }),
      "LOAN_TOO_LONG",
    );
    const id = await s.borrower.mutation(api.requests.create, {
      toolId: s.toolId,
      startDate: start,
      endDate: addDays(start, 29),
    });
    expect(id).toBeTruthy();
  });

  it("second overlapping request by same borrower is DUPLICATE_REQUEST", async () => {
    const s = await setup();
    const start = addDays(today(), 2);
    await s.borrower.mutation(api.requests.create, {
      toolId: s.toolId,
      startDate: start,
      endDate: addDays(start, 3),
    });
    await expectError(
      s.borrower.mutation(api.requests.create, {
        toolId: s.toolId,
        startDate: addDays(start, 3),
        endDate: addDays(start, 5),
      }),
      "DUPLICATE_REQUEST",
    );
    // non-overlapping range is fine
    const ok = await s.borrower.mutation(api.requests.create, {
      toolId: s.toolId,
      startDate: addDays(start, 4),
      endDate: addDays(start, 5),
    });
    expect(ok).toBeTruthy();
  });

  it("requires sign-in", async () => {
    const s = await setup();
    await expectError(
      s.t.mutation(api.requests.create, { toolId: s.toolId, startDate: today(), endDate: today() }),
      "NOT_SIGNED_IN",
    );
  });
});

async function pending(s: Awaited<ReturnType<typeof setup>>, offset = 1, len = 3) {
  const start = addDays(today(), offset);
  return await s.borrower.mutation(api.requests.create, {
    toolId: s.toolId,
    startDate: start,
    endDate: addDays(start, len - 1),
  });
}

describe("requests.approve / decline", () => {
  it("only owner can approve or decline (borrower -> NOT_REQUEST_OWNER, stranger -> NOT_REQUEST_PARTY)", async () => {
    const s = await setup();
    const id = await pending(s);
    await expectError(s.borrower.mutation(api.requests.approve, { requestId: id }), "NOT_REQUEST_OWNER");
    await expectError(s.stranger.mutation(api.requests.approve, { requestId: id }), "NOT_REQUEST_PARTY");
    await expectError(s.borrower.mutation(api.requests.decline, { requestId: id }), "NOT_REQUEST_OWNER");
    await expectError(s.stranger.mutation(api.requests.decline, { requestId: id }), "NOT_REQUEST_PARTY");
    await s.owner.mutation(api.requests.approve, { requestId: id });
    const row = await s.t.run((ctx) => ctx.db.get(id));
    expect(row?.status).toBe("approved");
    expect(row?.decidedAt).toBeTypeOf("number");
  });

  it("owner can decline a pending request, but not twice", async () => {
    const s = await setup();
    const id = await pending(s);
    await s.owner.mutation(api.requests.decline, { requestId: id });
    await expectError(s.owner.mutation(api.requests.decline, { requestId: id }), "INVALID_TRANSITION");
    await expectError(s.owner.mutation(api.requests.approve, { requestId: id }), "INVALID_TRANSITION");
  });

  it("approve conflicts with overlapping approved loan", async () => {
    const s = await setup();
    const first = await pending(s, 1, 5);
    const other = asUser(s.t, { subject: "stranger" });
    const second = await other.mutation(api.requests.create, {
      toolId: s.toolId,
      startDate: addDays(today(), 3),
      endDate: addDays(today(), 7),
    });
    await s.owner.mutation(api.requests.approve, { requestId: first });
    await expectError(s.owner.mutation(api.requests.approve, { requestId: second }), "LOAN_OVERLAP");
    // declining the conflicting one still works
    await s.owner.mutation(api.requests.decline, { requestId: second });
  });

  it("approve ignores returned loans", async () => {
    const s = await setup();
    const first = await pending(s, 1, 5);
    await s.owner.mutation(api.requests.approve, { requestId: first });
    await s.owner.mutation(api.requests.markReturned, { requestId: first });
    const second = await s.stranger.mutation(api.requests.create, {
      toolId: s.toolId,
      startDate: addDays(today(), 2),
      endDate: addDays(today(), 4),
    });
    await s.owner.mutation(api.requests.approve, { requestId: second });
  });

  it("approve rejects a pending request whose end date has passed", async () => {
    const s = await setup();
    const id = await s.t.run((ctx) =>
      ctx.db.insert("borrowRequests", {
        toolId: s.toolId,
        ownerId: s.ownerId,
        borrowerId: s.borrowerId,
        startDate: addDays(today(), -5),
        endDate: addDays(today(), -1),
        status: "pending",
        createdAt: Date.now(),
      }),
    );
    await expectError(s.owner.mutation(api.requests.approve, { requestId: id }), "DATES_PASSED");
    expect((await s.t.run((ctx) => ctx.db.get(id)))?.status).toBe("pending");
    // declining it is still allowed
    await s.owner.mutation(api.requests.decline, { requestId: id });
  });

  it("approve still allows a request that started but ends today", async () => {
    const s = await setup();
    const id = await s.t.run((ctx) =>
      ctx.db.insert("borrowRequests", {
        toolId: s.toolId,
        ownerId: s.ownerId,
        borrowerId: s.borrowerId,
        startDate: addDays(today(), -2),
        endDate: today(),
        status: "pending",
        createdAt: Date.now(),
      }),
    );
    await s.owner.mutation(api.requests.approve, { requestId: id });
    expect((await s.t.run((ctx) => ctx.db.get(id)))?.status).toBe("approved");
  });

  it("approve fails when the tool was removed", async () => {
    const s = await setup();
    const id = await pending(s);
    await s.t.run((ctx) => ctx.db.patch(s.toolId, { removedAt: Date.now() }));
    await expectError(s.owner.mutation(api.requests.approve, { requestId: id }), "TOOL_NOT_FOUND");
  });
});

describe("requests.cancel", () => {
  it("only by borrower and only while pending", async () => {
    const s = await setup();
    const id = await pending(s);
    await expectError(s.owner.mutation(api.requests.cancel, { requestId: id }), "NOT_BORROWER");
    await expectError(s.stranger.mutation(api.requests.cancel, { requestId: id }), "NOT_REQUEST_PARTY");
    await s.borrower.mutation(api.requests.cancel, { requestId: id });
    await expectError(s.borrower.mutation(api.requests.cancel, { requestId: id }), "INVALID_TRANSITION");

    const id2 = await pending(s, 10);
    await s.owner.mutation(api.requests.approve, { requestId: id2 });
    await expectError(s.borrower.mutation(api.requests.cancel, { requestId: id2 }), "INVALID_TRANSITION");
  });

  it("cancelled request frees the borrower to request again", async () => {
    const s = await setup();
    const id = await pending(s);
    await s.borrower.mutation(api.requests.cancel, { requestId: id });
    expect(await pending(s)).toBeTruthy();
  });
});

describe("requests.markReturned", () => {
  it("only when approved, only by owner", async () => {
    const s = await setup();
    const id = await pending(s);
    await expectError(s.owner.mutation(api.requests.markReturned, { requestId: id }), "INVALID_TRANSITION");
    await s.owner.mutation(api.requests.approve, { requestId: id });
    await expectError(s.borrower.mutation(api.requests.markReturned, { requestId: id }), "NOT_REQUEST_OWNER");
    await expectError(s.stranger.mutation(api.requests.markReturned, { requestId: id }), "NOT_REQUEST_PARTY");
    await s.owner.mutation(api.requests.markReturned, { requestId: id });
    const row = await s.t.run((ctx) => ctx.db.get(id));
    expect(row?.status).toBe("returned");
    expect(row?.returnedAt).toBeTypeOf("number");
    await expectError(s.owner.mutation(api.requests.markReturned, { requestId: id }), "INVALID_TRANSITION");
  });
});

describe("requests.mine / incoming", () => {
  it("show overdue for approved loans past endDate", async () => {
    const s = await setup();
    const overdueId = await s.t.run((ctx) =>
      ctx.db.insert("borrowRequests", {
        toolId: s.toolId,
        ownerId: s.ownerId,
        borrowerId: s.borrowerId,
        startDate: addDays(today(), -10),
        endDate: addDays(today(), -1),
        status: "approved",
        createdAt: 1,
      }),
    );
    const returnedId = await s.t.run((ctx) =>
      ctx.db.insert("borrowRequests", {
        toolId: s.toolId,
        ownerId: s.ownerId,
        borrowerId: s.borrowerId,
        startDate: addDays(today(), -30),
        endDate: addDays(today(), -20),
        status: "returned",
        createdAt: 2,
      }),
    );
    const mine = await s.borrower.query(api.requests.mine, {});
    const incoming = await s.owner.query(api.requests.incoming, {});
    for (const list of [mine, incoming]) {
      expect(list.find((r) => r._id === overdueId)?.overdue).toBe(true);
      expect(list.find((r) => r._id === returnedId)?.overdue).toBe(false);
    }
    // newest first
    expect(mine.map((r) => r._id)).toEqual([returnedId, overdueId]);
  });

  it("flag started for approved loans from their start date, and expired for stale pending ones", async () => {
    const s = await setup();
    const insert = (status: "pending" | "approved", startOffset: number, endOffset: number, createdAt: number) =>
      s.t.run((ctx) =>
        ctx.db.insert("borrowRequests", {
          toolId: s.toolId,
          ownerId: s.ownerId,
          borrowerId: s.borrowerId,
          startDate: addDays(today(), startOffset),
          endDate: addDays(today(), endOffset),
          status,
          createdAt,
        }),
      );
    const upcoming = await insert("approved", 1, 3, 1);
    const startsToday = await insert("approved", 0, 2, 2);
    const overdue = await insert("approved", -5, -1, 3);
    const stalePending = await insert("pending", -3, -1, 4);
    const livePending = await insert("pending", -1, 0, 5);
    for (const list of [
      await s.borrower.query(api.requests.mine, {}),
      await s.owner.query(api.requests.incoming, {}),
    ]) {
      const byId = (id: string) => list.find((r) => r._id === id);
      expect(byId(upcoming)).toMatchObject({ started: false, overdue: false, expired: false });
      expect(byId(startsToday)).toMatchObject({ started: true, overdue: false, expired: false });
      expect(byId(overdue)).toMatchObject({ started: true, overdue: true, expired: false });
      expect(byId(stalePending)).toMatchObject({ expired: true, overdue: false });
      expect(byId(livePending)).toMatchObject({ expired: false });
    }
  });

  it("exposes counterpart display name only, never email", async () => {
    const s = await setup();
    await pending(s);
    const mine = await s.borrower.query(api.requests.mine, {});
    const incoming = await s.owner.query(api.requests.incoming, {});
    expect(mine[0]?.counterpartName).toBe("Olive Owner");
    expect(incoming[0]?.counterpartName).toBe("Bob Borrower");
    expect(mine[0]?.toolName).toBe("Drill");
    expect(JSON.stringify([mine, incoming])).not.toContain("@example.com");
  });

  it("still resolves toolName for removed tools", async () => {
    const s = await setup();
    await pending(s);
    await s.t.run((ctx) => ctx.db.patch(s.toolId, { removedAt: Date.now() }));
    const mine = await s.borrower.query(api.requests.mine, {});
    expect(mine[0]?.toolName).toBe("Drill");
  });

  it("stranger cannot see others' requests", async () => {
    const s = await setup();
    await pending(s);
    expect(await s.stranger.query(api.requests.mine, {})).toEqual([]);
    expect(await s.stranger.query(api.requests.incoming, {})).toEqual([]);
    expect(await s.owner.query(api.requests.mine, {})).toEqual([]);
    expect(await s.borrower.query(api.requests.incoming, {})).toEqual([]);
  });
});
