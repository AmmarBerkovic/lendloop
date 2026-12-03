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
    await s.t.action(internal.outbox.deliver, { outboxId: row._id });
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
  });

  it("decline notifies borrower", async () => {
    const s = await setup();
    const a = await s.borrower.mutation(api.requests.create, { toolId: s.toolId, ...dates() });
    await s.owner.mutation(api.requests.decline, { requestId: a });
    await drain(s.t);
    const sent = fetchMock.mock.calls.map((c) => JSON.parse(c[1].body as string));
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
    const declined = fetchMock.mock.calls
      .map((c) => JSON.parse(c[1].body as string))
      .filter((p) => p.event === "request_declined");
    expect(declined.map((p) => p.requestId).sort()).toEqual([a, b].sort());
    expect(declined.every((p) => p.recipientEmail === "bob@example.com")).toBe(true);
  });
});
