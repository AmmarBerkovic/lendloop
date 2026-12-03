import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import { addDays, todayUtc } from "./lib/dates";
import { asUser, expectCode, makeT, seedUser } from "./test/helpers.setup";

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
    await expectCode(
      s.owner.mutation(api.requests.create, { toolId: s.toolId, startDate: today(), endDate: today() }),
      "FORBIDDEN",
    );
  });

  it("rejects a removed tool", async () => {
    const s = await setup();
    await s.t.run((ctx) => ctx.db.patch(s.toolId, { removedAt: Date.now() }));
    await expectCode(
      s.borrower.mutation(api.requests.create, { toolId: s.toolId, startDate: today(), endDate: today() }),
      "NOT_FOUND",
    );
  });

  it("rejects start date in the past", async () => {
    const s = await setup();
    await expectCode(
      s.borrower.mutation(api.requests.create, {
        toolId: s.toolId,
        startDate: addDays(today(), -1),
        endDate: today(),
      }),
      "INVALID",
    );
  });

  it("rejects malformed dates", async () => {
    const s = await setup();
    await expectCode(
      s.borrower.mutation(api.requests.create, { toolId: s.toolId, startDate: "2026-02-30", endDate: "2026-03-01" }),
      "INVALID",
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
    await expectCode(
      s.borrower.mutation(api.requests.create, {
        toolId: s.toolId,
        startDate: "2030-06-14",
        endDate: "2030-06-15",
      }),
      "INVALID",
    );
  });

  it("rejects end before start", async () => {
    const s = await setup();
    const start = addDays(today(), 5);
    await expectCode(
      s.borrower.mutation(api.requests.create, { toolId: s.toolId, startDate: start, endDate: addDays(start, -1) }),
      "INVALID",
    );
  });

  it("rejects 31-day loan, accepts 30-day loan", async () => {
    const s = await setup();
    const start = addDays(today(), 1);
    await expectCode(
      s.borrower.mutation(api.requests.create, { toolId: s.toolId, startDate: start, endDate: addDays(start, 30) }),
      "INVALID",
    );
    const id = await s.borrower.mutation(api.requests.create, {
      toolId: s.toolId,
      startDate: start,
      endDate: addDays(start, 29),
    });
    expect(id).toBeTruthy();
  });

  it("second overlapping request by same borrower is CONFLICT", async () => {
    const s = await setup();
    const start = addDays(today(), 2);
    await s.borrower.mutation(api.requests.create, {
      toolId: s.toolId,
      startDate: start,
      endDate: addDays(start, 3),
    });
    await expectCode(
      s.borrower.mutation(api.requests.create, {
        toolId: s.toolId,
        startDate: addDays(start, 3),
        endDate: addDays(start, 5),
      }),
      "CONFLICT",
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
    await expectCode(
      s.t.mutation(api.requests.create, { toolId: s.toolId, startDate: today(), endDate: today() }),
      "UNAUTHENTICATED",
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
  it("only owner can approve (borrower and stranger -> FORBIDDEN)", async () => {
    const s = await setup();
    const id = await pending(s);
    await expectCode(s.borrower.mutation(api.requests.approve, { requestId: id }), "FORBIDDEN");
    await expectCode(s.stranger.mutation(api.requests.approve, { requestId: id }), "FORBIDDEN");
    await expectCode(s.borrower.mutation(api.requests.decline, { requestId: id }), "FORBIDDEN");
    await expectCode(s.stranger.mutation(api.requests.decline, { requestId: id }), "FORBIDDEN");
    await s.owner.mutation(api.requests.approve, { requestId: id });
    const row = await s.t.run((ctx) => ctx.db.get(id));
    expect(row?.status).toBe("approved");
    expect(row?.decidedAt).toBeTypeOf("number");
  });

  it("owner can decline a pending request, but not twice", async () => {
    const s = await setup();
    const id = await pending(s);
    await s.owner.mutation(api.requests.decline, { requestId: id });
    await expectCode(s.owner.mutation(api.requests.decline, { requestId: id }), "CONFLICT");
    await expectCode(s.owner.mutation(api.requests.approve, { requestId: id }), "CONFLICT");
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
    await expectCode(s.owner.mutation(api.requests.approve, { requestId: second }), "CONFLICT");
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

  it("approve fails when the tool was removed", async () => {
    const s = await setup();
    const id = await pending(s);
    await s.t.run((ctx) => ctx.db.patch(s.toolId, { removedAt: Date.now() }));
    await expectCode(s.owner.mutation(api.requests.approve, { requestId: id }), "NOT_FOUND");
  });
});

describe("requests.cancel", () => {
  it("only by borrower and only while pending", async () => {
    const s = await setup();
    const id = await pending(s);
    await expectCode(s.owner.mutation(api.requests.cancel, { requestId: id }), "FORBIDDEN");
    await expectCode(s.stranger.mutation(api.requests.cancel, { requestId: id }), "FORBIDDEN");
    await s.borrower.mutation(api.requests.cancel, { requestId: id });
    await expectCode(s.borrower.mutation(api.requests.cancel, { requestId: id }), "CONFLICT");

    const id2 = await pending(s, 10);
    await s.owner.mutation(api.requests.approve, { requestId: id2 });
    await expectCode(s.borrower.mutation(api.requests.cancel, { requestId: id2 }), "CONFLICT");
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
    await expectCode(s.owner.mutation(api.requests.markReturned, { requestId: id }), "CONFLICT");
    await s.owner.mutation(api.requests.approve, { requestId: id });
    await expectCode(s.borrower.mutation(api.requests.markReturned, { requestId: id }), "FORBIDDEN");
    await expectCode(s.stranger.mutation(api.requests.markReturned, { requestId: id }), "FORBIDDEN");
    await s.owner.mutation(api.requests.markReturned, { requestId: id });
    const row = await s.t.run((ctx) => ctx.db.get(id));
    expect(row?.status).toBe("returned");
    expect(row?.returnedAt).toBeTypeOf("number");
    await expectCode(s.owner.mutation(api.requests.markReturned, { requestId: id }), "CONFLICT");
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
