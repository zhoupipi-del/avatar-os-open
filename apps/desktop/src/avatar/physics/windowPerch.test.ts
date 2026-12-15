import { describe, expect, it } from "vitest";
import { computeWindowPerchTarget } from "./windowPerch";

describe("computeWindowPerchTarget", () => {
  const workArea = { x: 0, y: 0, width: 1920, height: 1040 };

  it("perches on top of a normal foreground window", () => {
    const target = computeWindowPerchTarget(
      { x: 200, y: 300, width: 1000, height: 600 },
      workArea,
    );
    expect(target.mode).toBe("window-top");
    expect(target.y).toBeLessThan(300);
    expect(target.x).toBeGreaterThanOrEqual(0);
  });

  it("falls back to taskbar floor when window is too high", () => {
    const target = computeWindowPerchTarget(
      { x: 100, y: 20, width: 800, height: 600 },
      workArea,
    );
    expect(target.mode).toBe("taskbar-floor");
    expect(target.y).toBe(1040 - 280);
  });
});
