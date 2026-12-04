import { ConvexError } from "convex/values";
import { describe, expect, it } from "vitest";
import { fail, parseAppError } from "./errors";

function caught(fn: () => void): unknown {
  try {
    fn();
  } catch (e) {
    return e;
  }
  throw new Error("expected a throw");
}

describe("fail", () => {
  it("throws a ConvexError with the catalog code, reason and message", () => {
    const e = caught(() => fail("TOOL_NOT_FOUND"));
    expect(e).toBeInstanceOf(ConvexError);
    expect(parseAppError(e)).toEqual({
      code: "NOT_FOUND",
      reason: "TOOL_NOT_FOUND",
      message: "Tool not found.",
    });
  });

  it("fills parameterized messages from the arguments", () => {
    expect(parseAppError(caught(() => fail("LOAN_TOO_LONG", 30)))?.message).toBe(
      "A loan can last at most 30 days.",
    );
    expect(parseAppError(caught(() => fail("INVALID_TRANSITION", "declined", "approved")))).toEqual({
      code: "CONFLICT",
      reason: "INVALID_TRANSITION",
      message: "This request is declined, so it cannot be approved.",
    });
  });

  it("type-checks reasons and their arguments", () => {
    // These lines exist for `tsc`: each must be a compile error.
    // @ts-expect-error unknown reason
    caught(() => fail("NOT_A_REASON"));
    // @ts-expect-error missing argument
    caught(() => fail("LOAN_TOO_LONG"));
    // @ts-expect-error fixed message takes no arguments
    caught(() => fail("TOOL_NOT_FOUND", "extra"));
  });
});

describe("parseAppError", () => {
  it("returns null for anything that is not a catalog error", () => {
    expect(parseAppError(new Error("boom"))).toBeNull();
    expect(parseAppError(new ConvexError("plain string"))).toBeNull();
    expect(parseAppError(new ConvexError({ code: "NOT_FOUND", message: "no reason" }))).toBeNull();
    expect(parseAppError(new ConvexError({ code: "NOT_FOUND", reason: "MADE_UP", message: "x" }))).toBeNull();
    expect(parseAppError(new ConvexError({ code: "TEAPOT", reason: "TOOL_NOT_FOUND", message: "x" }))).toBeNull();
    expect(parseAppError(undefined)).toBeNull();
  });
});
