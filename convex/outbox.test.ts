import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { addDays, todayUtc } from "./lib/dates";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verify } from "./lib/signing";
import { asUser, makeT, seedUser } from "./test/helpers.setup";

const SECRET = "test-secret";

async function setup() {
  const t = makeT();
  const ownerId = await seedUser(t, { clerkId: "owner", name: "Olive Owner", email: "olive@example.com" });
  const borrowerId = await seedUser(t, { clerkId: "borrower", name: "Bob Borrower", email: "bob@example.com" });
  const adminId = await seedUser(t, { clerkId: "admin", role: "admin" });
  const toolId = await t.run((ctx) =>
    ctx.db.insert("tools", {
      ownerId,
      name: "Drill",
      category: "Power tools",
      condition: "good",
      description: "secret description",
      createdAt: Date.now(),
    }),
  );
  return {
    t,
    ownerId,
    borrowerId,
    adminId,
    toolId,
    owner: asUser(t, { subject: "owner" }),
    borrower: asUser(t, { subject: "borrower" }),
    admin: asUser(t, { subject: "admin" }),
  };
}

const dates = () => ({ startDate: todayUtc(), endDate: addDays(todayUtc(), 2) });
const rows = (t: Awaited<ReturnType<typeof setup>>["t"]) => t.run((ctx) => ctx.db.query("outbox").collect());

describe("outbox", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    vi.useFakeTimers();
    process.env.N8N_WEBHOOK_URL = "http://n8n.test/webhook/lendloop";
    process.env.LENDLOOP_WEBHOOK_SECRET = SECRET;
    fetchMock = vi.fn(async () => new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function drain(t: Awaited<ReturnType<typeof setup>>["t"]) {
    await t.finishAllScheduledFunctions(vi.runAllTimers);
  }

  it("creating a request enqueues one request_created to the owner", async () => {
    const s = await setup();
    const requestId = await s.borrower.mutation(api.requests.create, { toolId: s.toolId, ...dates() });
    await drain(s.t);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(Object.keys(body).sort()).toEqual([
      "endDate", "event", "eventId", "recipientEmail", "recipientFirstName", "requestId", "startDate", "toolName",
    ]);
    expect(body).toMatchObject({
      event: "request_created",
      requestId,
      toolName: "Drill",
      recipientEmail: "olive@example.com",
      recipientFirstName: "Olive",
    });
    expect(await rows(s.t)).toHaveLength(1);
  });

  it("delivered body carries a valid signature", async () => {
    const s = await setup();
    await s.borrower.mutation(api.requests.create, { toolId: s.toolId, ...dates() });
    await drain(s.t);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://n8n.test/webhook/lendloop");
    const headers = init.headers as Record<string, string>;
    expect(
      await verify({
        secret: SECRET,
        timestamp: Number(headers[TIMESTAMP_HEADER]),
        rawBody: init.body as string,
        signature: headers[SIGNATURE_HEADER],
        now: Math.floor(Date.now() / 1000),
      }),
    ).toBe(true);
  });

  it("2xx marks outbox sent", async () => {
    const s = await setup();
    await s.borrower.mutation(api.requests.create, { toolId: s.toolId, ...dates() });
    await drain(s.t);
    const [row] = await rows(s.t);
    expect(row.status).toBe("sent");
    expect(row.attempts).toBe(1);
  });

  it("500 then 200 retries once then sent, attempts === 2", async () => {
    const s = await setup();
    fetchMock.mockResolvedValueOnce(new Response("boom", { status: 500 }));
    await s.borrower.mutation(api.requests.create, { toolId: s.toolId, ...dates() });
    await drain(s.t);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [row] = await rows(s.t);
    expect(row.status).toBe("sent");
    expect(row.attempts).toBe(2);
  });

  it("five failures mark failed and appear in admin.failedAutomations", async () => {
    const s = await setup();
    fetchMock.mockResolvedValue(new Response("secret body", { status: 503 }));
    await s.borrower.mutation(api.requests.create, { toolId: s.toolId, ...dates() });
    await drain(s.t);
    expect(fetchMock).toHaveBeenCalledTimes(5);
    const [row] = await rows(s.t);
    expect(row.status).toBe("failed");
    expect(row.attempts).toBe(5);
    expect(row.lastError).toBe("n8n responded with HTTP 503");
    const failed = await s.admin.query(api.admin.failedAutomations, {});
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({ source: "outbox", message: "n8n responded with HTTP 503" });
  });

  it("network errors and missing config count as failed attempts", async () => {
    const s = await setup();
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    await s.borrower.mutation(api.requests.create, { toolId: s.toolId, ...dates() });
    await drain(s.t);
    expect((await rows(s.t))[0].status).toBe("failed");

    delete process.env.LENDLOOP_WEBHOOK_SECRET;
    await s.borrower.mutation(api.requests.create, {
      toolId: s.toolId,
      startDate: addDays(todayUtc(), 10),
      endDate: addDays(todayUtc(), 11),
    });
    await drain(s.t);
    const missing = (await rows(s.t))[1];
    expect(missing.status).toBe("failed");
    expect(missing.lastError).toMatch(/not configured/);
  });

  it("deliver is a no-op for a row that is already sent", async () => {
    const s = await setup();
    await s.borrower.mutation(api.requests.create, { toolId: s.toolId, ...dates() });
    await drain(s.t);
    const [row] = await rows(s.t);
    await s.t.action(internal.outbox.deliver, { outboxId: row._id, attempt: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((await rows(s.t))[0].attempts).toBe(1);
  });

  it("approve notifies borrower; cancel notifies owner", async () => {
    const s = await setup();
    const a = await s.borrower.mutation(api.requests.create, { toolId: s.toolId, ...dates() });
    await s.owner.mutation(api.requests.approve, { requestId: a });
    const b = await s.borrower.mutation(api.requests.create, {
      toolId: s.toolId,
      startDate: addDays(todayUtc(), 10),
      endDate: addDays(todayUtc(), 11),
    });
    await s.borrower.mutation(api.requests.cancel, { requestId: b });
    await s.owner.mutation(api.requests.markReturned, { requestId: a });
    await drain(s.t);
    const sent = fetchMock.mock.calls.map((c) => JSON.parse(c[1].body as string));
    const pick = (event: string, requestId: string) =>
      sent.find((p) => p.event === event && p.requestId === requestId)?.recipientEmail;
    expect(pick("request_approved", a)).toBe("bob@example.com");
    expect(pick("request_cancelled", b)).toBe("olive@example.com");
    expect(pick("request_returned", a)).toBe("bob@example.com");
    expect(sent.map((p) => p.event).sort()).toEqual([
      "request_approved",
      "request_cancelled",
      "request_created",
      "request_created",
      "request_returned",
    ]);
  });

  it("decline notifies borrower", async () => {
    const s = await setup();
    const a = await s.borrower.mutation(api.requests.create, { toolId: s.toolId, ...dates() });
    await s.owner.mutation(api.requests.decline, { requestId: a });
    await drain(s.t);
    const sent = fetchMock.mock.calls.map((c) => JSON.parse(c[1].body as string));
    expect(sent.map((p) => p.event).sort()).toEqual(["request_created", "request_declined"]);
    expect(sent.find((p) => p.event === "request_declined")?.recipientEmail).toBe("bob@example.com");
  });

  it("tool removal enqueues request_declined for each pending request", async () => {
    const s = await setup();
    const a = await s.borrower.mutation(api.requests.create, { toolId: s.toolId, ...dates() });
    const b = await s.borrower.mutation(api.requests.create, {
      toolId: s.toolId,
      startDate: addDays(todayUtc(), 10),
      endDate: addDays(todayUtc(), 11),
    });
    await s.owner.mutation(api.tools.remove, { toolId: s.toolId });
    await drain(s.t);
    expect(await rows(s.t)).toHaveLength(4); // 2 created + 2 declined
    const declined = fetchMock.mock.calls
      .map((c) => JSON.parse(c[1].body as string))
      .filter((p) => p.event === "request_declined");
    expect(declined).toHaveLength(2);
    expect(declined.map((p) => p.requestId).sort()).toEqual([a, b].sort());
    expect(declined.every((p) => p.recipientEmail === "bob@example.com")).toBe(true);
  });

  async function seedPending(t: Awaited<ReturnType<typeof setup>>["t"], requestId: string, over: object = {}) {
    return await t.run((ctx) =>
      ctx.db.insert("outbox", {
        kind: "request_created",
        payload: {
          requestId,
          event: "request_created",
          toolName: "Drill",
          recipientEmail: "olive@example.com",
          recipientFirstName: "Olive",
          startDate: "2030-01-01",
          endDate: "2030-01-02",
        },
        status: "pending",
        attempts: 0,
        nextAttemptAt: Date.now(),
        requestId: requestId as never,
        ...over,
      }),
    );
  }

  it("markAttempt applies the exact retry delays, then fails", async () => {
    const s = await setup();
    const requestId = await s.borrower.mutation(api.requests.create, { toolId: s.toolId, ...dates() });
    const [row] = await rows(s.t);
    const delays: (number | null)[] = [];
    for (let attempt = 0; attempt < 5; attempt++) {
      const before = Date.now();
      const r = await s.t.mutation(internal.outbox.markAttempt, {
        outboxId: row._id,
        attempt,
        ok: false,
        error: "x",
      });
      delays.push(r.retryInMs);
      const cur = (await rows(s.t))[0];
      if (r.retryInMs !== null) {
        expect(cur.nextAttemptAt).toBeGreaterThanOrEqual(before + r.retryInMs - 1_000);
        expect(cur.nextAttemptAt).toBeLessThanOrEqual(Date.now() + r.retryInMs + 1_000);
      }
    }
    expect(delays).toEqual([10_000, 30_000, 120_000, 600_000, null]);
    expect((await rows(s.t))[0].status).toBe("failed");
    expect(requestId).toBeTruthy();
  });

  it("a redirect response is not a success", async () => {
    const s = await setup();
    fetchMock.mockResolvedValue(new Response(null, { status: 302, headers: { Location: "http://x" } }));
    await s.borrower.mutation(api.requests.create, { toolId: s.toolId, ...dates() });
    await drain(s.t);
    expect(fetchMock.mock.calls[0][1].redirect).toBe("manual");
    expect((await rows(s.t))[0].status).toBe("failed");
  });

  it("a stale deliver run (old attempt number) is ignored", async () => {
    const s = await setup();
    const requestId = await s.borrower.mutation(api.requests.create, { toolId: s.toolId, ...dates() });
    const id = await seedPending(s.t, requestId, { attempts: 2 });
    await s.t.action(internal.outbox.deliver, { outboxId: id, attempt: 1 });
    expect(fetchMock).not.toHaveBeenCalled();
    const r = await s.t.mutation(internal.outbox.markAttempt, { outboxId: id, attempt: 1, ok: false });
    expect(r.retryInMs).toBeNull();
    expect((await s.t.run((ctx) => ctx.db.get(id)))?.attempts).toBe(2);
  });

  it("recovers a stranded pending row and delivers it", async () => {
    const s = await setup();
    const requestId = await s.borrower.mutation(api.requests.create, { toolId: s.toolId, ...dates() });
    await drain(s.t);
    fetchMock.mockClear();
    const id = await seedPending(s.t, requestId, { nextAttemptAt: Date.now() - 10 * 60_000 });
    // Fresh and not-yet-due rows are left alone.
    await seedPending(s.t, requestId, { nextAttemptAt: Date.now() + 5_000 });
    expect(await s.t.mutation(internal.outbox.recoverStranded, {})).toBe(1);
    const mid = await s.t.run((ctx) => ctx.db.get(id));
    expect(mid?.attempts).toBe(1);
    expect(mid?.nextAttemptAt).toBeGreaterThanOrEqual(Date.now() + 9_000);
    expect(mid?.nextAttemptAt).toBeLessThanOrEqual(Date.now() + 11_000);
    // A second sweep does not double-schedule.
    expect(await s.t.mutation(internal.outbox.recoverStranded, {})).toBe(0);
    await drain(s.t);
    expect((await s.t.run((ctx) => ctx.db.get(id)))?.status).toBe("sent");
    expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(1);
  });

  it("a row whose attempts keep being interrupted ends failed", async () => {
    const s = await setup();
    const requestId = await s.borrower.mutation(api.requests.create, { toolId: s.toolId, ...dates() });
    await drain(s.t);
    const id = await seedPending(s.t, requestId, { nextAttemptAt: Date.now() - 10 * 60_000 });
    for (let i = 0; i < 5; i++) {
      await s.t.mutation(internal.outbox.recoverStranded, {});
      await s.t.run((ctx) => ctx.db.patch(id, { nextAttemptAt: Date.now() - 10 * 60_000 }).catch(() => {}));
    }
    const row = await s.t.run((ctx) => ctx.db.get(id));
    expect(row?.status).toBe("failed");
    expect(row?.lastError).toBe("Delivery attempt was interrupted");
  });
});
