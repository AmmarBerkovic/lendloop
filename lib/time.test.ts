import { describe, expect, it } from "vitest";
import { formatRelative } from "./time";

const NOW = 1_800_000_000_000;

describe("formatRelative", () => {
  it("handles each unit with singular/plural", () => {
    expect(formatRelative(NOW - 5_000, NOW)).toBe("just now");
    expect(formatRelative(NOW - 59_999, NOW)).toBe("just now");
    expect(formatRelative(NOW - 60_000, NOW)).toBe("1 minute ago");
    expect(formatRelative(NOW - 5 * 60_000, NOW)).toBe("5 minutes ago");
    expect(formatRelative(NOW - 3_600_000, NOW)).toBe("1 hour ago");
    expect(formatRelative(NOW - 3 * 3_600_000, NOW)).toBe("3 hours ago");
    expect(formatRelative(NOW - 86_400_000, NOW)).toBe("1 day ago");
    expect(formatRelative(NOW - 2 * 86_400_000, NOW)).toBe("2 days ago");
  });
  it("treats future timestamps (clock skew) as just now", () => {
    expect(formatRelative(NOW + 10_000, NOW)).toBe("just now");
  });
});
