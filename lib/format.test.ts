import { describe, expect, it } from "vitest";
import { formatDate, formatRange } from "./format";

describe("formatDate", () => {
  it("renders the calendar date regardless of the process time zone", () => {
    expect(formatDate("2026-12-03")).toBe("Dec 3, 2026");
    expect(formatDate("2026-01-01")).toBe("Jan 1, 2026");
    expect(formatDate("2026-12-31")).toBe("Dec 31, 2026");
  });
});

describe("formatRange", () => {
  it("collapses single-day ranges", () => {
    expect(formatRange("2026-12-03", "2026-12-03")).toBe("Dec 3, 2026");
    expect(formatRange("2026-12-03", "2026-12-05")).toBe("Dec 3, 2026 to Dec 5, 2026");
  });
});
