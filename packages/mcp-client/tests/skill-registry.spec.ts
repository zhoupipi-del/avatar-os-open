import { describe, expect, it } from "vitest";
import { SkillPluginRegistry } from "../src/skill-registry";

describe("SkillPluginRegistry", () => {
  it("registers and lists valid skill plugins", () => {
    const registry = new SkillPluginRegistry();
    registry.register({
      id: "pomodoro-stretch",
      name: "Pomodoro Stretch",
      description: "Reminds user to stretch every 25 minutes",
      trigger: "interval",
      permissions: ["notification"],
      entryTool: "avatar.play_motion",
    });
    expect(registry.list()).toHaveLength(1);
    expect(registry.get("pomodoro-stretch")?.entryTool).toBe("avatar.play_motion");
  });

  it("rejects invalid plugin ids", () => {
    const registry = new SkillPluginRegistry();
    expect(() =>
      registry.register({
        id: "Bad ID",
        name: "Invalid",
        description: "desc",
        trigger: "manual",
        permissions: [],
        entryTool: "noop",
      }),
    ).toThrow(/Invalid skill plugin id/);
  });
});
