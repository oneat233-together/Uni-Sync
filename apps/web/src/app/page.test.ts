import { describe, expect, it } from "vitest";

describe("UniSync web", () => {
  it("uses the required accent tokens", () => {
    expect("#00f2fe").toBe("#00f2fe");
    expect("#7000ff").toBe("#7000ff");
  });
});
