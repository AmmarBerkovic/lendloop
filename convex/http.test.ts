import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { addDays, todayUtc } from "./lib/dates";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, sign } from "./lib/signing";
import { asUser, expectError, makeT, seedUser } from "./test/helpers.setup";

const SECRET = "test-secret";

beforeEach(() => {
  process.env.LENDLOOP_WEBHOOK_SECRET = SECRET;
});
afterEach(() => {
  delete process.env.LENDLOOP_WEBHOOK_SECRET;
});

async function setup() {
  const t = makeT();
  const ownerId = await seedUser(t, { clerkId: "owner", name: "Olive Owner", email: "olive@example.com" });
  const borrowerId = await seedUser(t, { clerkId: "borrower", name: "Bob Borrower", email: "bob@example.com" });
  await seedUser(t, { clerkId: "admin", role: "admin" });
  await seedUser(t, { clerkId: "stranger" });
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
  const loan = (status: "approved" | "pending" | "returned", endDate: string) =>
    t.run((ctx) =>
      ctx.db.insert("borrowRequests", {
        toolId,
        borrowerId,
        ownerId,
        startDate: addDays(todayUtc(), -10),
        endDate,
        status,
        createdAt: Date.now(),
      }),
    );
  return { t, loan };
}

const now = () => Math.floor(Date.now() / 1000);

async function signedHeaders(body: string, timestamp = now(), secret = SECRET) {
  return {
    [TIMESTAMP_HEADER]: String(timestamp),
    [SIGNATURE_HEADER]: await sign(secret, timestamp, body),
    "content-type": "application/json",
  };
}

const yesterday = () => addDays(todayUtc(), -1);

describe("GET /overdue-loans", () => {
  it("rejects unsigned request with 401", async () => {
    const s = await setup();
    const res = await s.t.fetch("/overdue-loans", { method: "GET" });
    expect(res.status).toBe(401);
    expect(res.headers.get("content-type")).toContain("application/json");
  });

  it("rejects bad signature, stale timestamp and malformed timestamp identically", async () => {
    const s = await setup();
    const bodies: string[] = [];
    const cases = [
      await signedHeaders("", now(), "wrong-secret"),
      await signedHeaders("", now() - 3600),
      { ...(await signedHeaders("")), [TIMESTAMP_HEADER]: `${now()}abc` },
      { ...(await signedHeaders("")), [TIMESTAMP_HEADER]: `${now()}.5` },
    ];
    for (const headers of cases) {
      const res = await s.t.fetch("/overdue-loans", { method: "GET", headers });
      expect(res.status).toBe(401);
      bodies.push(await res.text());
    }
    expect(new Set(bodies).size).toBe(1);
  });

  it("fails closed when the secret is not configured", async () => {
    const s = await setup();
    const headers = await signedHeaders("");
    delete process.env.LENDLOOP_WEBHOOK_SECRET;
    const res = await s.t.fetch("/overdue-loans", { method: "GET", headers });
    expect(res.status).toBeGreaterThanOrEqual(401);
    expect(res.status).not.toBe(200);
  });

  it("returns only overdue approved loans with minimal fields", async () => {
    const s = await setup();
    const overdue = await s.loan("approved", yesterday());
    await s.loan("approved", addDays(todayUtc(), 3));
    await s.loan("pending", yesterday());
    await s.loan("returned", yesterday());
    const res = await s.t.fetch("/overdue-loans", { method: "GET", headers: await signedHeaders("") });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
    const json = await res.json();
    expect(json.loans).toHaveLength(1);
    expect(Object.keys(json.loans[0]).sort()).toEqual(
      ["borrowerEmail", "borrowerFirstName", "endDate", "requestId", "toolName"],
    );
    expect(json.loans[0]).toEqual({
      requestId: overdue,
      borrowerEmail: "bob@example.com",
      borrowerFirstName: "Bob",
      toolName: "Drill",
      endDate: yesterday(),
    });
  });

  it("excludes loans already reminded today", async () => {
    const s = await setup();
    const reminded = await s.loan("approved", yesterday());
    const other = await s.loan("approved", yesterday());
    await s.t.run((ctx) =>
      ctx.db.insert("automationEvents", {
        requestId: reminded,
        type: "reminder_sent",
        idempotencyKey: `reminder:${reminded}:${todayUtc()}`,
        occurredAt: Date.now(),
      }),
    );
    const res = await s.t.fetch("/overdue-loans", { method: "GET", headers: await signedHeaders("") });
    const json = await res.json();
    expect(json.loans.map((l: { requestId: string }) => l.requestId)).toEqual([other]);
  });
});

describe("POST /automation-events", () => {
  const post = async (s: Awaited<ReturnType<typeof setup>>, body: string, headers?: Record<string, string>) =>
    s.t.fetch("/automation-events", { method: "POST", body, headers: headers ?? (await signedHeaders(body)) });

  it("records once and returns duplicate on retry", async () => {
    const s = await setup();
    const requestId = await s.loan("approved", yesterday());
    const body = JSON.stringify({ idempotencyKey: `reminder:${requestId}:${todayUtc()}`, type: "reminder_sent", requestId });
    const first = await post(s, body);
    expect(first.status).toBe(201);
    expect(await first.json()).toEqual({ status: "created" });
    const second = await post(s, body);
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({ status: "duplicate" });
    const rows = await s.t.run((ctx) => ctx.db.query("automationEvents").collect());
    expect(rows).toHaveLength(1);
    expect(rows[0].requestId).toBe(requestId);
  });

  it("rejects bad or missing signature with 401 and writes nothing", async () => {
    const s = await setup();
    const body = JSON.stringify({ idempotencyKey: "k1", type: "workflow_failed" });
    expect((await post(s, body, {})).status).toBe(401);
    expect((await post(s, body, await signedHeaders(body, now(), "nope"))).status).toBe(401);
    // signature over a different body
    expect((await post(s, body, await signedHeaders("{}"))).status).toBe(401);
    expect(await s.t.run((ctx) => ctx.db.query("automationEvents").collect())).toHaveLength(0);
  });

  it("rejects malformed bodies with 400 (after signature check)", async () => {
    const s = await setup();
    const bad = [
      "not json",
      "[]",
      "null",
      JSON.stringify({ type: "workflow_failed" }),
      JSON.stringify({ idempotencyKey: "", type: "workflow_failed" }),
      JSON.stringify({ idempotencyKey: "x".repeat(201), type: "workflow_failed" }),
      JSON.stringify({ idempotencyKey: "k", type: "bogus" }),
      JSON.stringify({ idempotencyKey: "k", type: "workflow_failed", detail: "d".repeat(501) }),
      JSON.stringify({ idempotencyKey: "k", type: "workflow_failed", detail: 5 }),
      JSON.stringify({ idempotencyKey: "k", type: "workflow_failed", requestId: "not-an-id" }),
      JSON.stringify({ idempotencyKey: "k", type: "workflow_failed", requestId: 7 }),
      JSON.stringify({ idempotencyKey: "k", type: "workflow_failed", extra: 1 }),
    ];
    for (const body of bad) {
      const res = await post(s, body);
      expect(res.status, body).toBe(400);
    }
    expect(await s.t.run((ctx) => ctx.db.query("automationEvents").collect())).toHaveLength(0);
  });

  it("accepts a request-less workflow_failed event with detail", async () => {
    const s = await setup();
    const res = await post(s, JSON.stringify({ idempotencyKey: "fail:1", type: "workflow_failed", detail: "boom" }));
    expect(res.status).toBe(201);
  });
});

describe("automation.activityFor", () => {
  it("is NOT_REQUEST_PARTY for non-parties, allowed to parties and admin, newest first", async () => {
    const s = await setup();
    const requestId: Id<"borrowRequests"> = await s.loan("approved", yesterday());
    await s.t.run(async (ctx) => {
      await ctx.db.insert("automationEvents", { requestId, type: "notification_sent", idempotencyKey: "a", occurredAt: 1000, detail: "first" });
      await ctx.db.insert("automationEvents", { requestId, type: "reminder_sent", idempotencyKey: "b", occurredAt: 2000 });
    });
    await expectError(asUser(s.t, { subject: "stranger" }).query(api.automation.activityFor, { requestId }), "NOT_REQUEST_PARTY");
    await expectError(s.t.query(api.automation.activityFor, { requestId }), "NOT_SIGNED_IN");
    for (const subject of ["owner", "borrower", "admin"]) {
      const rows = await asUser(s.t, { subject }).query(api.automation.activityFor, { requestId });
      expect(rows).toEqual([
        { type: "reminder_sent", occurredAt: 2000 },
        { type: "notification_sent", occurredAt: 1000, detail: "first" },
      ]);
    }
  });
});
