# AvatarOS Open Edition · VOID

**An open-source, cross-platform 3D Desktop Digital Companion System** built with React 18 + React Three Fiber 8 + `@pixiv/three-vrm` 3.5.3 + Tauri 2 (Rust). It integrates **3D rendering (VRM / Rigged GLB / 3DGS `.splat`), full-duplex voice & voice cloning, local vector long-term memory, MCP tool ecosystem, multi-tenant relay server, and remote messaging**.

> **Encrypted `.voidpack` Gift Packages**: Export your configured persona, API keys, cloned voice ID, and custom VRM model into a single `AES-GCM-256` encrypted `.voidpack` file.
> **Public Relay Server**: Built-in `packages/relay-server` with `Dockerfile`, Bearer auth, RPM rate limiting, and daily quotas.

---

## Core Capabilities

- **Transparent Always-on-Top Desktop Window**: Borderless, tray-controlled, with automatic click-through (`set_ignore_cursor_events`) when the avatar is sleepy or idle.
- **Window Perching & Circadian Lighting**: Computes safe perching coordinates on top of foreground windows (`windowPerch.ts`) and adapts key/fill lighting to daylight, sunset, and late-night modes (`ambientLighting.ts`).
- **Global Cursor Gaze Tracking**: Low-level mouse hook (`WH_MOUSE_LL` on Windows) with DPI calibration driving head/neck/spine look-at weights (`80% / 15% / 5%`).
- **3D Rendering Modes**:
  - Standard `.vrm` (VRM 0.x / 1.0 auto-normalization, blink controller, SpringBone physics).
  - Rigged `.glb` automatic bone mapping (`hips/spine/head/jaw/limbs`) and clip playback.
  - 3D Gaussian Splatting (`.splat`) drag-and-drop rendering.
- **Multimodal Interaction**: Cloud LLMs (DeepSeek, Qwen, OpenAI-compatible), local Ollama (`http://127.0.0.1:11434`), offline rule fallback, 8s voice cloning (CosyVoice2), streaming sentence-level TTS, 5-vowel audio spectrum lip-sync, VAD hands-free wake-up, and screenshot/image vision.
- **Long-Term Memory, Dashboard & Relationship Evolution**: Local SQLite (`memory_fact`), automatic fact extraction, anniversary/birthday greetings, 4-stage `RelationshipEngine`, `CompanionDashboard` visual summary, and natural-language reminders.
- **MCP, Skill Plugins, IM Bots & Mod Ecosystem**: Built-in `packages/mcp-client` with `SkillPluginRegistry`, `packages/relay-server` IM webhook adapter (Telegram / Feishu / Discord), `zh-CN` / `en-US` i18n, and `avatar-manifest.json` community mod specification (see [docs/avatar-mod-spec.md](docs/avatar-mod-spec.md)).

---

## Quick Start

Prerequisites: Node 20+, pnpm 9+, Rust (MSVC toolchain on Windows), WebView2, optional [Ollama](https://ollama.com).

```bash
pnpm install
pnpm dev                        # Browser preview at http://localhost:1420
pnpm --filter desktop tauri dev # Full desktop app
```

### Build Installer

```bash
pnpm --filter desktop tauri build
```

---

## Testing & CI

GitHub Actions CI (`.github/workflows/ci.yml`) runs on every push and pull request:

```bash
pnpm vitest run
pnpm --filter desktop exec vitest run
pnpm --filter desktop exec tsc --noEmit
pnpm --filter desktop exec vite build
```
