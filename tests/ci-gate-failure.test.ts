import { describe, expect, it } from "vitest";

describe("CI Gate failure injection", () => {
  it("fails on purpose", () => {
    expect(1).toBe(2);
  });
});
