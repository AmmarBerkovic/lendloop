import { ConvexError } from "convex/values";
import { describe, expect, it } from "vitest";
import { errorMessage } from "./errors";

describe("errorMessage", () => {
  it("uses the structured backend message", () => {
    expect(errorMessage(new ConvexError({ code: "CONFLICT", message: "Already approved." }))).toBe(
      "Already approved.",
    );
  });
  it("accepts a string payload", () => {
    expect(errorMessage(new ConvexError("Nope"))).toBe("Nope");
  });
  it("hides unexpected errors behind a generic message", () => {
    expect(errorMessage(new Error("socket hang up"))).toBe(
      "Something went wrong. Please try again.",
    );
    expect(errorMessage(undefined)).toBe("Something went wrong. Please try again.");
  });
});
