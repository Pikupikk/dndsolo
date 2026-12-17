import { describe, expect, it } from "vitest";
import { modifier, roll, rollStat } from "../../src/engine/dice";

describe("dadu", () => {
  it("hasil selalu dalam rentang", () => {
    expect(roll(20, () => 0)).toBe(1);
    expect(roll(20, () => 0.999)).toBe(20);
  });
  it("modifier sesuai aturan 5e", () => {
    expect(modifier(8)).toBe(-1);
    expect(modifier(15)).toBe(2);
  });
  it("stat maksimal 18", () => {
    expect(rollStat(() => 0.999)).toBe(18);
  });
});
