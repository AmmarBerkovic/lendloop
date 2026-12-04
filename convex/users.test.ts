import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import { firstName } from "./lib/people";
import { asUser, expectError, makeT, seedUser } from "./test/helpers.setup";

describe("users.store", () => {
  it("creates a user once and is idempotent", async () => {
    const t = makeT();
    const sam = asUser(t, { subject: "u1", email: "sam@example.com", name: "Sam Lee" });
    const a = await sam.mutation(api.users.store, {});
    const b = await sam.mutation(api.users.store, {});
    expect(a).toEqual(b);
    const rows = await t.run((ctx) => ctx.db.query("users").collect());
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ role: "user", trustedLender: false, name: "Sam Lee" });
  });

  it("lowercases the stored email", async () => {
    const t = makeT();
    const id = await asUser(t, { subject: "u9", email: " Sam@Example.COM " }).mutation(
      api.users.store,
      {},
    );
    expect((await t.run((ctx) => ctx.db.get(id)))?.email).toBe("sam@example.com");
  });

  it("falls back to email local-part when name missing", async () => {
    const t = makeT();
    const id = await asUser(t, { subject: "u2", email: "sam@example.com" }).mutation(
      api.users.store,
      {},
    );
    const row = await t.run((ctx) => ctx.db.get(id));
    expect(row?.name).toBe("sam");
  });

  it("refreshes email/name but never role or trustedLender", async () => {
    const t = makeT();
    await seedUser(t, {
      clerkId: "u3",
      email: "old@example.com",
      name: "Old",
      role: "admin",
      trustedLender: true,
    });
    await asUser(t, { subject: "u3", email: "new@example.com", name: "New" }).mutation(
      api.users.store,
      {},
    );
    const rows = await t.run((ctx) => ctx.db.query("users").collect());
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      email: "new@example.com",
      name: "New",
      role: "admin",
      trustedLender: true,
    });
  });

  it("rejects signed-out callers and identities without email", async () => {
    const t = makeT();
    await expectError(t.mutation(api.users.store, {}), "NOT_SIGNED_IN");
    await expectError(asUser(t, { subject: "u4" }).mutation(api.users.store, {}), "MISSING_EMAIL");
  });
});

describe("users.me", () => {
  it("returns null when signed out", async () => {
    expect(await makeT().query(api.users.me, {})).toBeNull();
  });

  it("returns only id, name, role, trustedLender", async () => {
    const t = makeT();
    await seedUser(t, { clerkId: "u5", name: "Ada" });
    const me = await asUser(t, { subject: "u5", email: "a@b.c" }).query(api.users.me, {});
    expect(Object.keys(me!).sort()).toEqual(["_id", "name", "role", "trustedLender"]);
  });
});

describe("admin", () => {
  it("promote makes a user admin", async () => {
    const t = makeT();
    const id = await seedUser(t, { email: "boss@example.com" });
    await t.mutation(internal.admin.promote, { email: "boss@example.com" });
    expect((await t.run((ctx) => ctx.db.get(id)))?.role).toBe("admin");
  });

  it("promote matches email regardless of case", async () => {
    const t = makeT();
    const id = await seedUser(t, { email: "sam@x.com" });
    await t.mutation(internal.admin.promote, { email: "  Sam@X.com " });
    expect((await t.run((ctx) => ctx.db.get(id)))?.role).toBe("admin");
  });

  it("promote fails with DUPLICATE_EMAIL when several users share the email", async () => {
    const t = makeT();
    const a = await seedUser(t, { email: "dup@x.com" });
    const b = await seedUser(t, { email: "dup@x.com" });
    await expectError(t.mutation(internal.admin.promote, { email: "dup@x.com" }), "DUPLICATE_EMAIL");
    expect((await t.run((ctx) => ctx.db.get(a)))?.role).toBe("user");
    expect((await t.run((ctx) => ctx.db.get(b)))?.role).toBe("user");
  });

  it("promote throws NO_USER_WITH_EMAIL for unknown email", async () => {
    await expectError(
      makeT().mutation(internal.admin.promote, { email: "nobody@example.com" }),
      "NO_USER_WITH_EMAIL",
    );
  });

  it("requireAdmin rejects regular users with NOT_ADMIN", async () => {
    const t = makeT();
    await seedUser(t, { clerkId: "u6" });
    await expectError(asUser(t, { subject: "u6" }).query(api.admin.listUsers, {}), "NOT_ADMIN");
  });

  it("requireAdmin rejects signed-out callers with NOT_SIGNED_IN", async () => {
    await expectError(makeT().query(api.admin.listUsers, {}), "NOT_SIGNED_IN");
  });

  it("requireAdmin lets admins list users", async () => {
    const t = makeT();
    await seedUser(t, { clerkId: "u7", role: "admin" });
    const list = await asUser(t, { subject: "u7" }).query(api.admin.listUsers, {});
    expect(list).toHaveLength(1);
  });
});

describe("firstName", () => {
  it("never returns empty", () => {
    expect(firstName({ name: "", email: "x@y.z" })).toBe("x");
    expect(firstName({ name: "Ada Lovelace", email: "a@b.c" })).toBe("Ada");
    expect(firstName({ name: "   ", email: "q@b.c" })).toBe("q");
  });
});
