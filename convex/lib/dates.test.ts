import { describe, expect, it } from "vitest";
import { addDays, daysInclusive, isIsoDate, rangesOverlap, todayUtc } from "./dates";

describe("dates", () => {
  it("todayUtc uses the UTC calendar day", () => {
    expect(todayUtc(Date.UTC(2026, 0, 1, 23, 59))).toBe("2026-01-01");
  });
  it("isIsoDate accepts only real calendar dates", () => {
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("2026-2-3")).toBe(false);
    expect(isIsoDate("2026-02-28")).toBe(true);
    expect(isIsoDate("2028-02-29")).toBe(true);
  });
  it("addDays crosses month and year boundaries", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });
  it("daysInclusive counts both ends", () => {
    expect(daysInclusive("2026-01-01", "2026-01-30")).toBe(30);
    expect(daysInclusive("2026-01-01", "2026-01-01")).toBe(1);
  });
  it("rangesOverlap is inclusive", () => {
    expect(rangesOverlap("2026-01-01", "2026-01-05", "2026-01-05", "2026-01-09")).toBe(true);
    expect(rangesOverlap("2026-01-01", "2026-01-05", "2026-01-06", "2026-01-09")).toBe(false);
  });
});
