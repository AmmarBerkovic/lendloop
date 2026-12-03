import { describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { findSecrets } from "./check-workflows.mjs";

const wf = (obj) => JSON.stringify(obj, null, 2);
const HEX40 = "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678";

describe("findSecrets", () => {
  it("flags literal password-like values and masks them", () => {
    const findings = findSecrets(wf({ nodes: [{ parameters: { password: "hunter2" } }] }));
    expect(findings).toHaveLength(1);
    expect(findings[0]).toContain("nodes[0].parameters.password");
    expect(findings[0]).not.toContain("hunter2");
  });

  it.each(["apiKey", "api_key", "token", "clientSecret", "authorization", "privateKey"])(
    "flags literal %s",
    (key) => {
      expect(findSecrets(wf({ [key]: "literal-value" }))).toHaveLength(1);
    },
  );

  it("flags raw n8n ownership metadata (shared project holds the owner's name and email)", () => {
    const raw = { id: "w1", nodes: [], shared: [{ project: { name: "Jane Doe <jane@example.com>" } }] };
    const findings = findSecrets(wf([raw]));
    expect(findings).toHaveLength(1);
    expect(findings[0]).toContain("shared");
    expect(findings[0]).not.toContain("jane@example.com");
  });

  it("flags PEM blocks", () => {
    expect(findSecrets(wf({ note: "-----BEGIN PRIVATE KEY-----\nabc" })).length).toBeGreaterThan(0);
  });

  it("flags Clerk keys, whsec_ and Bearer literals", () => {
    expect(findSecrets(wf({ a: "sk_test_abcdefghijklmnop" }))).toHaveLength(1);
    expect(findSecrets(wf({ a: "sk_live_abcdefghijklmnop" }))).toHaveLength(1);
    expect(findSecrets(wf({ a: "whsec_abcdefghijkl" }))).toHaveLength(1);
    expect(findSecrets(wf({ a: "Bearer abc.def.ghi" }))).toHaveLength(1);
  });

  it("flags long hex literals (40 and 64 chars)", () => {
    const f = findSecrets(wf({ a: HEX40 }));
    expect(f).toHaveLength(1);
    expect(f[0]).not.toContain(HEX40);
    expect(findSecrets(wf({ a: "ab".repeat(32) }))).toHaveLength(1);
  });

  it("ignores n8n expressions", () => {
    const json = wf({
      parameters: {
        headerValue: "={{ $env.LENDLOOP_WEBHOOK_SECRET }}",
        token: "={{ $env.SOMETHING }}",
        authorization: "=Bearer {{ $env.X }}",
      },
    });
    expect(findSecrets(json)).toEqual([]);
  });

  it("ignores credential references", () => {
    const json = wf({
      nodes: [{ credentials: { smtp: { id: "abc123", name: "Mailpit SMTP" } } }],
    });
    expect(findSecrets(json)).toEqual([]);
  });

  it("ignores UUIDs, versionId, webhookId and instanceId", () => {
    const uuid = "123e4567-e89b-12d3-a456-426614174000";
    const json = wf({
      id: uuid,
      versionId: uuid,
      nodes: [{ id: uuid, webhookId: uuid }],
      meta: { instanceId: HEX40 + "a1b2c3d4e5f60718293a4b5c6d7e8f90" },
    });
    expect(findSecrets(json)).toEqual([]);
  });

  it("ignores empty secret-ish values", () => {
    expect(findSecrets(wf({ password: "", token: null }))).toEqual([]);
  });

  it("reports invalid JSON via raw-text fallback", () => {
    expect(findSecrets("{ not json -----BEGIN RSA PRIVATE KEY-----").length).toBeGreaterThan(0);
  });
});

describe("CLI", () => {
  const script = join(import.meta.dirname, "check-workflows.mjs");
  const run = (root) => spawnSync("node", [script], { cwd: root, encoding: "utf8" });

  it("exits 0 when n8n/workflows is missing or empty", () => {
    const root = mkdtempSync(join(tmpdir(), "wf-"));
    expect(run(root).status).toBe(0);
    mkdirSync(join(root, "n8n", "workflows"), { recursive: true });
    const r = run(root);
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/no workflow/i);
  });

  it("exits 1 with file and path when a secret is found, 0 when clean", () => {
    const root = mkdtempSync(join(tmpdir(), "wf-"));
    const dir = join(root, "n8n", "workflows");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "ok.json"), wf({ a: "={{ $env.X }}" }));
    expect(run(root).status).toBe(0);
    writeFileSync(join(dir, "bad.json"), wf({ parameters: { password: "hunter2" } }));
    const r = run(root);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("bad.json");
    expect(r.stderr).toContain("parameters.password");
    expect(r.stderr).not.toContain("hunter2");
  });

  it("also scans credential definitions in n8n/credentials/", () => {
    const root = mkdtempSync(join(tmpdir(), "wf-"));
    const dir = join(root, "n8n", "credentials");
    mkdirSync(dir, { recursive: true });
    const cred = (password) => wf([{ name: "Mailpit SMTP", type: "smtp", data: { user: "", password, host: "mailpit" } }]);
    writeFileSync(join(dir, "smtp.json"), cred(""));
    expect(run(root).status).toBe(0);
    writeFileSync(join(dir, "smtp.json"), cred("hunter2"));
    const r = run(root);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("n8n/credentials/smtp.json");
    expect(r.stderr).toContain("data.password");
    expect(r.stderr).not.toContain("hunter2");
  });
});
