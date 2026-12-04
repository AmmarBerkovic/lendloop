import { ConvexError } from "convex/values";
import { describe, expect, it } from "vitest";
import { errorMessage } from "./errors";

describe("errorMessage", () => {
  it("uses the catalog message of a backend error", () => {
    const e = new ConvexError({ code: "NOT_FOUND", reason: "TOOL_NOT_FOUND", message: "Tool not found." });
    expect(errorMessage(e)).toBe("Tool not found.");
  });
  it("accepts a string payload", () => {
    expect(errorMessage(new ConvexError("Nope"))).toBe("Nope");
  });
  it("hides malformed payloads and unexpected errors behind a generic message", () => {
    const fallback = "Something went wrong. Please try again.";
    expect(errorMessage(new ConvexError({ code: "CONFLICT", reason: "MADE_UP", message: "x" }))).toBe(fallback);
    expect(errorMessage(new Error("socket hang up"))).toBe(fallback);
    expect(errorMessage(undefined)).toBe(fallback);
  });
});
