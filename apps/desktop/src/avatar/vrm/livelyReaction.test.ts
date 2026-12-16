import { describe, expect, it } from "vitest";
import { pickIdleLivelyMotion, pickTapReaction } from "./livelyReaction";

describe("livelyReaction", () => {
  it("cycles through tap reactions with motion and bubble text", () => {
    const first = pickTapReaction(0);
    const second = pickTapReaction(1);
    expect(first.motion).toBe("GREET");
    expect(first.bubbleText.length).toBeGreaterThan(0);
    expect(second.motion).not.toBe(first.motion);
  });

  it("picks lively idle motions", () => {
    expect(pickIdleLivelyMotion(0)).toBe("HAPPY_IDLE");
    expect(pickIdleLivelyMotion(2)).toBe("GREET_ALT");
  });
});
