/**
 * HMAC-SHA256 request signing shared by Convex HTTP endpoints and the
 * Convex -> n8n outbox sender.
 *
 *   signature = hex(HMAC-SHA256(secret, `${timestamp}.${rawBody}`))
 *
 * `timestamp` is Unix seconds, sent as X-LendLoop-Timestamp; the signature is
 * sent as X-LendLoop-Signature. GET requests sign an empty body. Uses only Web
 * Crypto so it runs in the Convex V8 runtime, Node and the edge-runtime tests.
 */

export const TIMESTAMP_HEADER = "X-LendLoop-Timestamp";
export const SIGNATURE_HEADER = "X-LendLoop-Signature";
/** Maximum allowed clock skew / replay window, in seconds. */
export const MAX_SKEW_SECONDS = 300;

const encoder = new TextEncoder();

function toHex(bytes: Uint8Array): string {
  let out = "";
  for (const b of bytes) out += b.toString(16).padStart(2, "0");
  return out;
}

/** Signs `${timestamp}.${rawBody}`; returns lowercase hex. Throws on an empty secret. */
export async function sign(secret: string, timestamp: number, rawBody: string): Promise<string> {
  if (!secret) throw new Error("Signing secret must not be empty");
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, encoder.encode(`${timestamp}.${rawBody}`));
  return toHex(new Uint8Array(mac));
}

/** Constant-time (for equal lengths) string comparison; false on length mismatch. */
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Verifies a signature. Fails closed: returns false (never throws) for an empty
 * secret, a non-integer/stale/future timestamp (> 300 s from `now`, in seconds),
 * a malformed signature, or a mismatch.
 */
export async function verify(args: {
  secret: string;
  timestamp: number;
  rawBody: string;
  signature: string;
  now: number;
}): Promise<boolean> {
  const { secret, timestamp, rawBody, signature, now } = args;
  if (!secret) return false;
  if (!Number.isSafeInteger(timestamp) || !Number.isFinite(now)) return false;
  if (Math.abs(now - timestamp) > MAX_SKEW_SECONDS) return false;
  // Lowercase hex only: that is exactly what sign() emits.
  if (!/^[0-9a-f]{64}$/.test(signature)) return false;
  const expected = await sign(secret, timestamp, rawBody);
  return timingSafeEqual(expected, signature);
}
