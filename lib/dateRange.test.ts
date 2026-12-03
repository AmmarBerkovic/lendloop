import { describe, expect, it } from "vitest";
import { addDays } from "@/convex/lib/dates";
import { validateRange } from "./dateRange";

const TODAY = "2026-12-03";

describe("validateRange", () => {
  it("accepts a range starting today", () => {
    expect(validateRange(TODAY, TODAY, TODAY)).toBeNull();
  });
  it("accepts exactly 30 days inclusive", () => {
    expect(validateRange(TODAY, addDays(TODAY, 29), TODAY)).toBeNull();
  });
  it("rejects 31 days", () => {
    expect(validateRange(TODAY, addDays(TODAY, 30), TODAY)).toMatch(/at most 30 days/);
  });
  it("rejects a start in the past", () => {
    expect(validateRange(addDays(TODAY, -1), TODAY, TODAY)).toMatch(/past/);
  });
  it("rejects an end before the start", () => {
    expect(validateRange(addDays(TODAY, 2), addDays(TODAY, 1), TODAY)).toMatch(/before the start/);
  });
  it("rejects missing or invalid dates", () => {
    expect(validateRange("", "", TODAY)).toMatch(/Choose/);
    expect(validateRange("2026-02-30", TODAY, TODAY)).toMatch(/Choose/);
  });
});
