#!/usr/bin/env node
// Exports the LendLoop workflows from the running n8n container into n8n/workflows/
// using the n8n CLI, keeping only the portable workflow definition.
//
// The raw CLI export also contains instance metadata: the owner's personal project
// (their name and email), project/user ids, timestamps and version ids. That is PII
// and noise, so only an allow-list of fields is written. Run check-workflows after.
//
// Usage: node scripts/export-workflows.mjs   (requires `docker compose up`)

import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const WORKFLOWS = {
  LendLoopNotify01: "request-notification.json",
  LendLoopRemind01: "overdue-reminders.json",
  LendLoopErrors01: "error-handler.json",
};

// Everything else in the export is instance-specific.
const KEEP = ["id", "name", "nodes", "connections", "settings", "pinData", "tags"];

const n8n = (...args) =>
  execFileSync("docker", ["compose", "exec", "-T", "n8n", ...args], { encoding: "utf8" });

for (const [id, file] of Object.entries(WORKFLOWS)) {
  const tmp = `/tmp/lendloop-export-${id}.json`;
  n8n("n8n", "export:workflow", `--id=${id}`, `--output=${tmp}`);
  const exported = JSON.parse(n8n("cat", tmp));
  n8n("rm", "-f", tmp);
  const workflow = Array.isArray(exported) ? exported[0] : exported;
  const clean = Object.fromEntries(KEEP.map((k) => [k, workflow[k]]));
  // Imports start inactive; publish explicitly after import (see README).
  clean.active = false;
  clean.pinData = {}; // never ship pinned sample data
  writeFileSync(join("n8n", "workflows", file), `${JSON.stringify(clean, null, 2)}\n`);
  console.log(`exported ${id} -> n8n/workflows/${file}`);
}
