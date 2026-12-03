#!/usr/bin/env node
// Secret scanner for committed n8n definitions (n8n/workflows/*.json, n8n/credentials/*.json).
//
// Secrets must live in env vars / n8n credentials, never in exported JSON.
// Usage: node scripts/check-workflows.mjs   (exit 1 if anything suspicious is found)

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// Keys whose literal (non-expression) value is treated as a secret.
const SECRET_KEY = /^(password|passwd|pwd|secret|token|apikey|api_key|authorization|privatekey|private_key|clientsecret|client_secret|accesstoken|access_token|refreshtoken|refresh_token)$/i;

// Keys that hold identifiers, not secrets. n8n exports ids as UUIDs or long
// hex/random strings (workflow id, versionId, webhookId, meta.instanceId is a
// 64-char hex hash), which would otherwise trip the long-hex rule.
const SAFE_KEYS = new Set(["id", "versionId", "webhookId", "instanceId"]);

// A raw `n8n export:workflow` carries instance ownership metadata: "shared" holds the
// owner's personal project, which is named after their name and email (PII).
// scripts/export-workflows.mjs strips it; this catches a raw export committed by hand.
const PII_KEYS = new Set(["shared"]);

// Value patterns that are secrets regardless of the key they sit under.
const VALUE_RULES = [
  { re: /-----BEGIN/, reason: "PEM block" },
  { re: /\bsk_(test|live)_[A-Za-z0-9]+/, reason: "Clerk secret key" },
  { re: /\bwhsec_[A-Za-z0-9]+/, reason: "webhook signing secret (whsec_)" },
  { re: /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/, reason: "literal Bearer token" },
  // Not preceded/followed by hex or "-" so UUIDs (8-4-4-4-12) never match.
  { re: /(?<![0-9a-fA-F-])[0-9a-fA-F]{32,}(?![0-9a-fA-F-])/, reason: "long hex literal (>= 32 chars)" },
];

// n8n expressions start with "=" and reference runtime values ({{ ... }}).
const isExpression = (v) => v.startsWith("=");

const mask = (v) => (v.length <= 4 ? "****" : `${v.slice(0, 2)}***(${v.length} chars)`);

/**
 * Scan an exported workflow (JSON text) and return human-readable findings.
 * Findings never contain the full secret value.
 * @param {string} json
 * @returns {string[]}
 */
export function findSecrets(json) {
  let parsed;
  try {
    parsed = JSON.parse(json);
  } catch {
    // Not valid JSON: fall back to scanning the raw text line by line.
    return scanRawText(json);
  }
  const findings = [];
  walk(parsed, "$", null, findings);
  return findings;
}

function walk(node, path, key, findings) {
  if (Array.isArray(node)) {
    node.forEach((item, i) => walk(item, `${path}[${i}]`, key, findings));
    return;
  }
  if (node && typeof node === "object") {
    for (const [k, v] of Object.entries(node)) {
      // Credential references ({ id, name }) are pointers, not secrets.
      if (k === "credentials") continue;
      const childPath = path === "$" ? k : `${path}.${k}`;
      if (PII_KEYS.has(k)) {
        findings.push(`${childPath.replace(/^\$\.?/, "")}: n8n ownership metadata (owner name/email); export with scripts/export-workflows.mjs`);
        continue;
      }
      walk(v, childPath, k, findings);
    }
    return;
  }
  if (typeof node !== "string" || node === "") return;
  if (isExpression(node)) return;
  if (key && SAFE_KEYS.has(key)) return;

  const display = path.replace(/^\$\.?/, "") || "$";
  if (key && SECRET_KEY.test(key)) {
    findings.push(`${display}: literal value for secret-like key "${key}" (${mask(node)})`);
    return;
  }
  for (const { re, reason } of VALUE_RULES) {
    const m = node.match(re);
    if (m) {
      findings.push(`${display}: ${reason} (${mask(m[0])})`);
      return;
    }
  }
}

function scanRawText(text) {
  const findings = [];
  text.split(/\r?\n/).forEach((line, i) => {
    for (const { re, reason } of VALUE_RULES) {
      const m = line.match(re);
      if (m) findings.push(`line ${i + 1}: ${reason} (${mask(m[0])})`);
    }
  });
  return findings;
}

// Committed n8n definitions: exported workflows and importable credential stubs.
const SCAN_DIRS = ["n8n/workflows", "n8n/credentials"];

function main() {
  const files = SCAN_DIRS.flatMap((rel) => {
    const dir = join(process.cwd(), ...rel.split("/"));
    return existsSync(dir)
      ? readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => `${rel}/${f}`)
      : [];
  });
  if (files.length === 0) {
    console.log("check-workflows: no workflow or credential files in n8n/, nothing to scan.");
    return 0;
  }
  let failed = false;
  for (const file of files) {
    const findings = findSecrets(readFileSync(join(process.cwd(), ...file.split("/")), "utf8"));
    for (const f of findings) console.error(`${file}: ${f}`);
    if (findings.length) failed = true;
  }
  if (failed) {
    console.error("check-workflows: possible secrets found. Use $env expressions or n8n credentials.");
    return 1;
  }
  console.log(`check-workflows: ${files.length} file(s) scanned, no secrets found.`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main());
}
