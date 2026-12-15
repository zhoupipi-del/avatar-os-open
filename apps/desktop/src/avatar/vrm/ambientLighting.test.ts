import { describe, expect, it } from "vitest";
import { getCircadianLighting } from "./ambientLighting";

describe("getCircadianLighting", () => {
  it("returns warm late-night lighting at 23:00", () => {
    const preset = getCircadianLighting(23, true);
    expect(preset.phase).toBe("late-night");
    expect(preset.keyLightColor).toBe("#ffd6a5");
  });

  it("returns daylight lighting at 10:00", () => {
    const preset = getCircadianLighting(10);
    expect(preset.phase).toBe("daylight");
    expect(preset.keyLightIntensity).toBe(1.3);
  });
});
