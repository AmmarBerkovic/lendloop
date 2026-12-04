import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { addDays, todayUtc } from "./lib/dates";
import { asUser, expectError, makeT, seedUser, type TestConvex } from "./test/helpers.setup";

const valid = {
  name: "Cordless drill",
  category: "Power tools",
  condition: "good" as const,
  description: "18V drill with two batteries.",
};

async function setup() {
  const t = makeT();
  const ownerId = await seedUser(t, {
    clerkId: "owner",
    name: "Olive Owner",
    email: "olive@example.com",
  });
  const otherId = await seedUser(t, { clerkId: "other", name: "Otto Other" });
  return {
    t,
    ownerId,
    otherId,
    owner: asUser(t, { subject: "owner" }),
    other: asUser(t, { subject: "other" }),
  };
}

async function seedRequest(
  t: TestConvex,
  toolId: Id<"tools">,
  ownerId: Id<"users">,
  borrowerId: Id<"users">,
  status: "pending" | "approved" | "returned",
  startDate: string,
  endDate: string,
) {
  return await t.run((ctx) =>
    ctx.db.insert("borrowRequests", {
      toolId,
      ownerId,
      borrowerId,
      status,
      startDate,
      endDate,
      createdAt: Date.now(),
    }),
  );
}

describe("tools", () => {
  it("listPublic returns only name and category, signed out", async () => {
    const { t, owner } = await setup();
    await owner.mutation(api.tools.create, valid);
    const rows = await t.query(api.tools.listPublic, {});
    expect(rows).toHaveLength(1);
    expect(Object.keys(rows[0]!).sort()).toEqual(["category", "name"]);
  });

  it("listPublic omits a tool currently on loan", async () => {
    const { t, owner, ownerId, otherId } = await setup();
    const toolId = await owner.mutation(api.tools.create, valid);
    await seedRequest(t, toolId, ownerId, otherId, "approved", todayUtc(), addDays(todayUtc(), 3));
    expect(await t.query(api.tools.listPublic, {})).toEqual([]);
  });

  it("create requires sign-in", async () => {
    const { t } = await setup();
    await expectError(t.mutation(api.tools.create, valid), "NOT_SIGNED_IN");
  });

  it("create rejects whitespace name, long description, unknown category", async () => {
    const { owner } = await setup();
    await expectError(owner.mutation(api.tools.create, { ...valid, name: "   " }), "FIELD_REQUIRED");
    await expectError(
      owner.mutation(api.tools.create, { ...valid, description: "x".repeat(501) }),
      "FIELD_TOO_LONG",
    );
    await expectError(
      owner.mutation(api.tools.create, { ...valid, category: "Weapons" }),
      "UNKNOWN_CATEGORY",
    );
  });

  it("create trims and collapses whitespace in the name", async () => {
    const { t, owner } = await setup();
    const id = await owner.mutation(api.tools.create, { ...valid, name: "  Hedge   trimmer " });
    expect((await t.run((ctx) => ctx.db.get(id)))?.name).toBe("Hedge trimmer");
  });

  it("create keeps line breaks in the description but trims it", async () => {
    const { t, owner } = await setup();
    const id = await owner.mutation(api.tools.create, {
      ...valid,
      description: "  Includes:\r\n- two   batteries\n\n\n\n- charger  \n ",
    });
    expect((await t.run((ctx) => ctx.db.get(id)))?.description).toBe(
      "Includes:\n- two batteries\n\n- charger",
    );
  });

  it("update by non-owner is NOT_TOOL_OWNER; owner can update", async () => {
    const { owner, other } = await setup();
    const toolId = await owner.mutation(api.tools.create, valid);
    await expectError(
      other.mutation(api.tools.update, { toolId, ...valid, name: "Hijack" }),
      "NOT_TOOL_OWNER",
    );
    await owner.mutation(api.tools.update, { toolId, ...valid, name: "Better drill" });
    const mine = await owner.query(api.tools.mine, {});
    expect(mine[0]?.name).toBe("Better drill");
  });

  it("update of a removed tool is TOOL_NOT_FOUND", async () => {
    const { owner } = await setup();
    const toolId = await owner.mutation(api.tools.create, valid);
    await owner.mutation(api.tools.remove, { toolId });
    await expectError(owner.mutation(api.tools.update, { toolId, ...valid }), "TOOL_NOT_FOUND");
  });

  it("browse requires sign-in, filters by category, shows owner name only", async () => {
    const { t, owner, other } = await setup();
    await owner.mutation(api.tools.create, valid);
    await owner.mutation(api.tools.create, { ...valid, name: "Rake", category: "Garden" });
    await expectError(t.query(api.tools.browse, {}), "NOT_SIGNED_IN");
    const garden = await other.query(api.tools.browse, { category: "Garden" });
    expect(garden.map((c) => c.name)).toEqual(["Rake"]);
    expect(garden[0]).toMatchObject({ ownerName: "Olive Owner", isMine: false, available: true });
    expect(JSON.stringify(garden)).not.toContain("olive@example.com");
    expect((await owner.query(api.tools.browse, {}))[0]?.isMine).toBe(true);
  });

  it("browse marks tool unavailable during an approved loan covering today", async () => {
    const { t, owner, other, ownerId, otherId } = await setup();
    const toolId = await owner.mutation(api.tools.create, valid);
    await seedRequest(
      t,
      toolId,
      ownerId,
      otherId,
      "approved",
      addDays(todayUtc(), -1),
      addDays(todayUtc(), 2),
    );
    expect((await other.query(api.tools.browse, {}))[0]?.available).toBe(false);
    expect((await owner.query(api.tools.mine, {}))[0]?.available).toBe(false);
  });

  it("mine.hasActiveLoan is true for any approved un-returned loan, even a future one", async () => {
    const { t, owner, ownerId, otherId } = await setup();
    const toolId = await owner.mutation(api.tools.create, valid);
    expect((await owner.query(api.tools.mine, {}))[0]?.hasActiveLoan).toBe(false);
    await seedRequest(
      t,
      toolId,
      ownerId,
      otherId,
      "approved",
      addDays(todayUtc(), 5),
      addDays(todayUtc(), 7),
    );
    const row = (await owner.query(api.tools.mine, {}))[0];
    expect(row).toMatchObject({ available: true, hasActiveLoan: true });
    await expectError(owner.mutation(api.tools.remove, { toolId }), "TOOL_ON_LOAN");
  });

  it("overdue approved loan still counts as unavailable; future or returned does not", async () => {
    const { t, owner, other, ownerId, otherId } = await setup();
    const toolId = await owner.mutation(api.tools.create, valid);
    const id = await seedRequest(
      t,
      toolId,
      ownerId,
      otherId,
      "approved",
      addDays(todayUtc(), -10),
      addDays(todayUtc(), -5),
    );
    expect((await other.query(api.tools.browse, {}))[0]?.available).toBe(false);
    await t.run((ctx) => ctx.db.patch(id, { status: "returned" }));
    await seedRequest(
      t,
      toolId,
      ownerId,
      otherId,
      "approved",
      addDays(todayUtc(), 5),
      addDays(todayUtc(), 7),
    );
    expect((await other.query(api.tools.browse, {}))[0]?.available).toBe(true);
  });

  it("remove with an active approved loan is TOOL_ON_LOAN", async () => {
    const { t, owner, ownerId, otherId } = await setup();
    const toolId = await owner.mutation(api.tools.create, valid);
    await seedRequest(t, toolId, ownerId, otherId, "approved", todayUtc(), addDays(todayUtc(), 2));
    await expectError(owner.mutation(api.tools.remove, { toolId }), "TOOL_ON_LOAN");
  });

  it("remove by non-owner is NOT_TOOL_OWNER", async () => {
    const { owner, other } = await setup();
    const toolId = await owner.mutation(api.tools.create, valid);
    await expectError(other.mutation(api.tools.remove, { toolId }), "NOT_TOOL_OWNER");
  });

  it("remove declines pending requests and hides tool from listPublic", async () => {
    const { t, owner, ownerId, otherId } = await setup();
    const toolId = await owner.mutation(api.tools.create, valid);
    const reqId = await seedRequest(
      t,
      toolId,
      ownerId,
      otherId,
      "pending",
      todayUtc(),
      addDays(todayUtc(), 2),
    );
    await owner.mutation(api.tools.remove, { toolId });
    expect((await t.run((ctx) => ctx.db.get(reqId)))?.status).toBe("declined");
    expect(await t.query(api.tools.listPublic, {})).toEqual([]);
    expect(await owner.query(api.tools.mine, {})).toEqual([]);
  });
});
