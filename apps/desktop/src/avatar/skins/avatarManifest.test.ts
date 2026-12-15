import { describe, expect, it } from "vitest";
import { validateAvatarManifest } from "./avatarManifest";

describe("validateAvatarManifest", () => {
  it("accepts a valid VRM mod manifest", () => {
    const res = validateAvatarManifest({
      schemaVersion: 1,
      id: "void-cyber",
      name: "Void Cyber",
      model: { type: "vrm", entry: "model.vrm" },
      animations: { idle: "animations/idle.vrma" },
    });
    expect(res.valid).toBe(true);
    expect(res.errors).toEqual([]);
  });

  it("rejects path traversal and invalid model types", () => {
    const res = validateAvatarManifest({
      schemaVersion: 1,
      id: "Bad_ID",
      name: "",
      model: { type: "fbx", entry: "../secret.fbx" },
    });
    expect(res.valid).toBe(false);
    expect(res.errors.length).toBeGreaterThanOrEqual(3);
  });
});
