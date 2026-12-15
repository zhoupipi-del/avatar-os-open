# AvatarOS Community Mod Specification (`avatar-manifest.json`)

To share or load a custom 3D avatar package in AvatarOS, place a folder containing `avatar-manifest.json` alongside your model and animation assets.

## Directory Structure

```text
my-avatar-mod/
├── avatar-manifest.json
├── model.vrm          # or model.glb / model.splat
└── animations/        # optional .vrma clips
    ├── idle.vrma
    └── wave.vrma
```

## Schema

```json
{
  "schemaVersion": 1,
  "id": "my-custom-avatar",
  "name": "My Custom Avatar",
  "author": "community-creator",
  "version": "1.0.0",
  "model": {
    "type": "vrm",
    "entry": "model.vrm"
  },
  "animations": {
    "idle": "animations/idle.vrma",
    "wave": "animations/wave.vrma"
  },
  "persona": {
    "systemPrompt": "You are a friendly desktop companion."
  }
}
```

- `schemaVersion`: Must be `1`.
- `id`: Lowercase alphanumeric slug (`^[a-z0-9-]+$`).
- `model.type`: One of `"vrm" | "glb" | "splat"`.
- `model.entry`: Relative path to the model file (no `..` traversal).
