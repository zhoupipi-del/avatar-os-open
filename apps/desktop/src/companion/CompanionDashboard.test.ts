import { describe, expect, it } from "vitest";
import { summarizeMemoryCount } from "./CompanionDashboard";

describe("CompanionDashboard", () => {
  it("sums memory category counts safely", () => {
    expect(summarizeMemoryCount({ 喜好: 4, 约定: 2, 工作: 3 })).toBe(9);
  });
});
