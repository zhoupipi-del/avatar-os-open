export interface SkillPluginManifest {
  id: string;
  name: string;
  description: string;
  trigger: "manual" | "interval" | "event";
  permissions: Array<"clipboard" | "workspace" | "network" | "notification">;
  entryTool: string;
}

export class SkillPluginRegistry {
  private readonly plugins = new Map<string, SkillPluginManifest>();

  register(manifest: SkillPluginManifest): void {
    if (!/^[a-z0-9-]+$/.test(manifest.id)) {
      throw new Error(`Invalid skill plugin id: ${manifest.id}`);
    }
    if (!manifest.entryTool.trim()) {
      throw new Error("entryTool must be non-empty");
    }
    this.plugins.set(manifest.id, manifest);
  }

  unregister(id: string): boolean {
    return this.plugins.delete(id);
  }

  list(): SkillPluginManifest[] {
    return Array.from(this.plugins.values());
  }

  get(id: string): SkillPluginManifest | undefined {
    return this.plugins.get(id);
  }
}
