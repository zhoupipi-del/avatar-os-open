export type AvatarModelType = "vrm" | "glb" | "splat";

export interface AvatarModManifest {
  schemaVersion: 1;
  id: string;
  name: string;
  author?: string;
  version?: string;
  model: {
    type: AvatarModelType;
    entry: string;
  };
  animations?: Record<string, string>;
  persona?: {
    systemPrompt?: string;
  };
}

export interface ManifestValidationResult {
  valid: boolean;
  errors: string[];
}

const VALID_ID_RE = /^[a-z0-9-]+$/;
const VALID_MODEL_TYPES: AvatarModelType[] = ["vrm", "glb", "splat"];

function hasPathTraversal(p: string): boolean {
  return p.includes("..") || p.startsWith("/") || p.startsWith("\\");
}

export function validateAvatarManifest(input: unknown): ManifestValidationResult {
  const errors: string[] = [];
  if (!input || typeof input !== "object") {
    return { valid: false, errors: ["Manifest must be a JSON object"] };
  }

  const m = input as Record<string, unknown>;
  if (m.schemaVersion !== 1) {
    errors.push("schemaVersion must be 1");
  }
  if (typeof m.id !== "string" || !VALID_ID_RE.test(m.id)) {
    errors.push("id must be a lowercase alphanumeric slug");
  }
  if (typeof m.name !== "string" || m.name.trim().length === 0) {
    errors.push("name must be a non-empty string");
  }

  if (!m.model || typeof m.model !== "object") {
    errors.push("model must be an object");
  } else {
    const model = m.model as Record<string, unknown>;
    if (!VALID_MODEL_TYPES.includes(model.type as AvatarModelType)) {
      errors.push("model.type must be one of vrm, glb, splat");
    }
    if (typeof model.entry !== "string" || model.entry.trim().length === 0 || hasPathTraversal(model.entry)) {
      errors.push("model.entry must be a safe relative path");
    }
  }

  if (m.animations !== undefined) {
    if (!m.animations || typeof m.animations !== "object" || Array.isArray(m.animations)) {
      errors.push("animations must be a key-value map");
    } else {
      for (const [key, val] of Object.entries(m.animations as Record<string, unknown>)) {
        if (typeof val !== "string" || hasPathTraversal(val)) {
          errors.push(`animations.${key} must be a safe relative path`);
        }
      }
    }
  }

  return { valid: errors.length === 0, errors };
}
