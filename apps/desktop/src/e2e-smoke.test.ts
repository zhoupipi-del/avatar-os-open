import { describe, expect, it } from "vitest";
import { SKIN_REGISTRY, CURRENT_SKIN_ID } from "./avatar/skins/SkinRegistry";
import { t, getSupportedLocales } from "./i18n";

describe("Desktop frontend smoke", () => {
  it("registers default skin and expected skin variants", () => {
    expect(SKIN_REGISTRY[CURRENT_SKIN_ID]).toBeDefined();
    expect(Object.keys(SKIN_REGISTRY).length).toBeGreaterThanOrEqual(2);
  });

  it("provides zh-CN and en-US i18n translations", () => {
    expect(getSupportedLocales()).toEqual(["zh-CN", "en-US"]);
    expect(t("app.title", "zh-CN")).toContain("AvatarOS");
    expect(t("app.title", "en-US")).toContain("AvatarOS");
  });
});
