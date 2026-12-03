import { describe, expect, test } from "vitest";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, sign, timingSafeEqual, verify } from "./signing";

const SECRET = "test-secret";
const BODY = '{"a":1}';
const TS = 1700000000;
// Computed independently with node:crypto createHmac("sha256", "test-secret").update('1700000000.{"a":1}')
const KNOWN = "8cb2c3355fca388e9ac2caec004f4d5d7045d74937ab5faad61dc11682247a9f";

describe("signing", () => {
  test("header names", () => {
    expect(TIMESTAMP_HEADER).toBe("X-LendLoop-Timestamp");
    expect(SIGNATURE_HEADER).toBe("X-LendLoop-Signature");
  });

  test("sign matches a known HMAC-SHA256 vector", async () => {
    expect(await sign(SECRET, TS, BODY)).toBe(KNOWN);
  });

  test("verify accepts a fresh valid signature", async () => {
    const signature = await sign(SECRET, TS, BODY);
    expect(await verify({ secret: SECRET, timestamp: TS, rawBody: BODY, signature, now: TS + 10 })).toBe(true);
  });

  test("verify accepts an empty body (GET)", async () => {
    const signature = await sign(SECRET, TS, "");
    expect(await verify({ secret: SECRET, timestamp: TS, rawBody: "", signature, now: TS })).toBe(true);
  });

  test("rejects tampered body, wrong secret and wrong timestamp", async () => {
    const signature = await sign(SECRET, TS, BODY);
    const base = { secret: SECRET, timestamp: TS, rawBody: BODY, signature, now: TS };
    expect(await verify({ ...base, rawBody: '{"a":2}' })).toBe(false);
    expect(await verify({ ...base, secret: "other" })).toBe(false);
    expect(await verify({ ...base, timestamp: TS + 1 })).toBe(false);
  });

  test("rejects timestamp 301 s old and 301 s in the future, accepts 300 s", async () => {
    const mk = async (ts: number) => ({ secret: SECRET, timestamp: ts, rawBody: BODY, signature: await sign(SECRET, ts, BODY) });
    const now = TS;
    expect(await verify({ ...(await mk(now - 301)), now })).toBe(false);
    expect(await verify({ ...(await mk(now + 301)), now })).toBe(false);
    expect(await verify({ ...(await mk(now - 300)), now })).toBe(true);
    expect(await verify({ ...(await mk(now + 300)), now })).toBe(true);
  });

  test("rejects non-hex, wrong-length and empty signatures", async () => {
    const base = { secret: SECRET, timestamp: TS, rawBody: BODY, now: TS };
    expect(await verify({ ...base, signature: "z".repeat(64) })).toBe(false);
    expect(await verify({ ...base, signature: KNOWN.slice(0, 62) })).toBe(false);
    expect(await verify({ ...base, signature: "" })).toBe(false);
  });

  test("rejects an uppercase-hex signature (the sender only emits lowercase)", async () => {
    const signature = await sign(SECRET, TS, BODY);
    const base = { secret: SECRET, timestamp: TS, rawBody: BODY, now: TS };
    expect(await verify({ ...base, signature })).toBe(true);
    expect(await verify({ ...base, signature: signature.toUpperCase() })).toBe(false);
  });

  test("rejects NaN, Infinity and non-integer timestamps", async () => {
    for (const timestamp of [NaN, Infinity, TS + 0.5]) {
      const signature = await sign(SECRET, TS, BODY);
      expect(await verify({ secret: SECRET, timestamp, rawBody: BODY, signature, now: TS })).toBe(false);
    }
  });

  test("fails closed with an empty secret", async () => {
    await expect(sign("", TS, BODY)).rejects.toThrow();
    expect(await verify({ secret: "", timestamp: TS, rawBody: BODY, signature: KNOWN, now: TS })).toBe(false);
  });

  test("timingSafeEqual", () => {
    expect(timingSafeEqual("abc", "abc")).toBe(true);
    expect(timingSafeEqual("abc", "abd")).toBe(false);
    expect(timingSafeEqual("abc", "abcd")).toBe(false);
    expect(timingSafeEqual("", "")).toBe(true);
  });
});
