# AvatarOS Open Edition · VOID

**面向公开运营与跨平台开源生态的 3D 桌面数字生命体系统**：基于 React 18 + React Three Fiber 8 + `@pixiv/three-vrm` 3.5.3 + Tauri 2（Rust）构建，集成了 **3D（VRM / 通用骨骼 GLB / 3DGS `.splat`）、全双工语音与克隆、本地向量长期记忆、MCP 工具生态、多端中转网关与远程上线**。

> 💝 **私人陪伴与加密礼物包**：支持一键导出 `AES-GCM-256` 加密的 `.voidpack` 礼物包，对方拖入窗口即可换装并锁定配置；一步步指南见 **[docs/companion-guide.md](docs/companion-guide.md)**。
> 🌐 **公开运营中转网关**：内置 `packages/relay-server`（含 `Dockerfile` 与限流配额），支持服务端托管 API Key 与手机端远程喊话。

---

## ✨ 核心功能说明书

### 1. 鲜活的 3D 身体与桌面物理交互
- **透明常驻桌面小窗**：无边框透明置顶、不占任务栏，支持系统托盘控制（左键显示/隐藏，右键「总在最前 / 开机自动启动 / 退出」）。
- **犯困/睡眠自动点击穿透**：当角色进入疲惫或睡眠状态时，窗口自动启用 `set_ignore_cursor_events` 点击穿透，鼠标可直接穿透小人操作背后的桌面与软件；清醒时自动恢复可交互。
- **全屏鼠标视线跟随（高分屏 DPI 校准）**：基于 Windows 低级鼠标钩子（`WH_MOUSE_LL` 无锁原子节流）与 `devicePixelRatio` 逻辑坐标换算，按头/颈/脊柱 `80% / 15% / 5%` 权重自然看向你的光标。
- **VRM / 通用骨骼 GLB / 3DGS (`.splat`) 三模渲染与一键换装**：
  - 支持标准 `.vrm`（VRM 0.x / 1.0 自动转正、缺失表情自动合成）；
  - 支持通用带骨骼 `.glb` 自动映射 `hips/spine/head/jaw/四肢` 骨骼并播放内置动画；
  - 支持 3D Gaussian Splatting（`.splat`）高斯点云模型直接拖入渲染。
- **桌面散步与自定义招牌动作**：空闲时会在当前显示器工作区（不含任务栏）内随机散步，你一碰鼠标/键盘或开始说话立即停下转回正面；支持在 `public/avatars/void/animations/custom/motions.json` 中登记自定义 `.vrma` 招牌动作（如比心、挠头）。
- **窗口边缘栖息与昼夜光影**：支持计算前台窗口顶部边缘栖息坐标（`windowPerch.ts`）与随昼夜/系统深浅色模式自适应的三段式环境光（`ambientLighting.ts`）。
- **背景音乐节拍律动**：自动识别后台正在播放曲目的音乐软件（网易云音乐、QQ音乐、Spotify、汽水音乐、酷狗、Apple Music 等），空闲待机时头部随音乐节拍柔和摇摆点头。

### 2. 全模态自然交互（文字 + 双向语音 + 识图/截屏）
- **三模大脑实时切换**：
  - **云端大模型（推荐）**：内置 DeepSeek、通义千问（阿里云百炼）预设，并支持任意 OpenAI 兼容接口（Kimi、智谱、火山方舟、OpenAI 等）。
  - **本机 Ollama**：默认连接 `http://127.0.0.1:11434`（如 `qwen2.5:7b`），完全本地运行。
  - **离线规则脑**：断网或未配 Key 时自动平滑降级，永不报错白屏。
- **8 秒声音克隆 + 流式分句预合成快出声**：
  - 支持在 ⚙ 设置中上传 8–10 秒单人录音一键复刻个人音色（基于硅基流动 CosyVoice2）。
  - **流式首句预热 + 多分句并行预合成**：大模型流式生成刚吐出第一小句时即刻在后台预热合成语音，长句拆分为短分句流水线连播，大幅降低首字出声等待时间。
  - **真实五元音频谱口型**：克隆语音播放时实时分析 WebAudio 频谱驱动 `aa / ih / ou / ee / oh` 五元音嘴型；系统语音模式下自动回落文本 Viseme 节奏嘴型。
- **语音输入 + 开口即打断 + 免按键语音唤醒（VAD）**：
  - 点击输入框右侧 **麦克风按钮** 即可说话（优先使用硅基流动 `SenseVoiceSmall` 高精度识别，无 Key 时自动降级浏览器原生语音识别），**按下开口瞬间自动打断**角色正在进行的朗读或思考。
  - 可在 ⚙ 设置中开启 **「免按键语音唤醒」**（带迟滞阈值与 240ms 瞬态噪声过滤，且在角色自身播音时自动抑制回声），直接对着电脑开口即可对话。
- **多模态「看图 / 粘贴截图 / 一键截屏」共情**：
  - 支持**直接把图片拖进小人窗口**、在输入框 **`Ctrl+V` 粘贴截图**、点击 **图片按钮** 选图，或点击 **截屏按钮（取景框图标）** 一键截取当前屏幕/窗口画面发给视觉大模型（如 `Qwen-VL` / `GPT-4o` 等）一起看图聊天。

### 3. 长期记忆、纪念日守护、关系演化与贴心小闹钟
- **双层 SQLite 记忆与自动事实提炼**：
  - 多轮对话全量落盘本地 SQLite（浏览器预览模式下退回 `localStorage`）。
  - 后台大模型在对话攒够轮数或空闲时，自动提炼 8 类长期事实（`名字 / 喜好 / 作息 / 关系 / 工作 / 健康 / 约定 / 其他`）存入 `memory_fact` 表，支持在 ⚙ 设置「她记得的事」中随时查看、单条删除或全部清空。
  - **隐私拦截与自然淡出**：含密码、口令、身份证、银行卡等敏感词的内容强制拦截不入库；超过 30 天未提及的旧杂事自动淡出上下文，全局保留最新 50 条。
- **重要日子与纪念日每日首启祝福**：
  - 自动比对记忆中的生日、纪念日或固定星期日程（如 `10月6日`、`每周五`），当天首次唤醒时自动播放开心跳跃动作（`BOUNCE_HAPPY`）并主动送上祝福，同时在当日对话提示词中高亮提醒。
- **四阶长期关系演化**：
  - 内核 `RelationshipEngine` 根据相伴自然天数、熟悉度、信任度与依恋度，从 **初识 $\rightarrow$ 逐渐熟悉 $\rightarrow$ 默契熟稔 $\rightarrow$ 深厚羁绊** 4 个阶段自然演进，动态解锁更亲昵松弛的对话语气与更高频的空闲招牌动作。
- **前台窗口轻感知（隐私脱敏）**：
  - 自动将当前前台窗口归类为 `写代码 / 写文档办公 / 做设计 / 看视频 / 听歌 / 玩游戏 / 浏览网页` 并统计连续时长（如连续办公 45 分钟），主动关心不再盲目；遇到银行、支付、密码、无痕浏览等窗口时强制丢弃，绝不记录原始标题。
- **口语化「贴心小闹钟 / 定时提醒」**：
  - 直接对她说 **「20分钟后提醒我把汤关火」**、**「半小时后喊我休息」** 或 **「下午3点半提醒我开周会」**，即可自动定好本地持久化闹钟（重启不丢，可在 ⚙ 设置中查看或取消），到点时主动停下散步、挥手喊你。

### 5. 开源生态、MCP 工具与前沿实验室
- **MCP 工具调用生态与技能插件引擎（`packages/mcp-client`）**：内置时间、闹钟、记忆检索、桌面感知、剪贴板读写与安全打开网页等工具，支持 `SkillPluginRegistry` 热注册外部技能插件及接入外部 HTTP JSON-RPC 2.0 MCP Server。
- **公开运营中转网关与 IM 机器人适配（`packages/relay-server`）**：提供多租户 Bearer Token 鉴权、RPM 限流、每日配额、`Dockerfile` 一键部署，内置 Telegram / 飞书 / Discord Webhook 归一化适配器（`im-adapter.ts`），支持手机端远程对话接力。
- **陪伴仪表盘、国际化与社区 Mod 规范**：内置 `CompanionDashboard` 展示关系阶段/好感度/记忆分类统计，支持 `zh-CN` / `en-US` 双语切换（`src/i18n/`）及 `avatar-manifest.json` 社区角色包规范（见 [docs/avatar-mod-spec.md](docs/avatar-mod-spec.md)）。
- **创意工坊、酒馆角色卡与多角色小剧场**：支持导入 SillyTavern `.png` / `.json` 角色卡，支持开启副角色「小团子」同屏捧哏，支持零依赖本地语义向量记忆检索（`VectorMemoryStore`）与隐私优先的本地摄像头情绪感知。
- **Win / macOS / Linux 三端原生感知与 CI**：Windows / macOS / Linux 前台窗口与音乐曲目感知，配套 `.github/workflows/ci-release.yml` 自动构建三端安装包。
- **一键加密导出/导入 `.voidpack`**：
  - 在 ⚙ 设置面板点击 **「导出加密礼物包」**，即可将当前调好的 **配置 + API Key + 克隆音色 ID + 人设 + 自定义 VRM 模型** 经 `PBKDF2-SHA256 + AES-GCM-256` 加密打包为单个 `.voidpack` 文件（二进制内无任何明文 `sk-...` 密钥）。
  - 接收方只需点击「导入 .voidpack」或**直接把 `.voidpack` 拖进小人窗口**，即可一键完成换装与配置，并自动锁定隐藏后台设置。
- **伦理底线与合规提醒**：
  - 代码内置不可覆盖的安全底线（被认真问及身份时诚实说明是数字分身；遇到身体不适、危险或自伤倾向时温柔安抚并明确引导联系本人或拨打 120 / 110），内置首次使用提示与连续使用 2 小时休息提醒。

---

## 🚀 快速开始（Windows）

前置：Node 20+、pnpm 9+、Rust（MSVC 工具链）、WebView2（Win10/11 自带）、可选 [Ollama](https://ollama.com)。

```bash
pnpm install
ollama pull qwen2.5:7b          # 用云端大模型可跳过此步
pnpm --filter desktop tauri dev # 或双击 start-demo.bat
```

纯浏览器预览（无需编译 Rust）：
```bash
pnpm dev                        # 打开 http://localhost:1420
```
> Tauri 专属能力（全局鼠标、点击穿透、SQLite、窗口感知、开机自启）在纯浏览器下会自动平滑降级，不报错。

### 构建安装包

```bash
pnpm --filter desktop tauri build   # 产物：src-tauri/target/release/bundle/msi/*.msi
```

---

## ⚙️ 常用操作与快捷方式

| 操作 | 方式 |
|---|---|
| **唤醒底部输入栏** | 鼠标移到小人身上自动浮现，移开 2.5 秒后自动收起 |
| **文字聊天** | 输入框打字按 `Enter` 发送；小人思考或说话中途按 `Esc` 或点停止按钮可随时打断 |
| **语音说话 / 随时插话** | 点击输入框右侧 **🎤 麦克风按钮**（开口瞬间自动打断上一轮回复），或在 ⚙ 中开启「免按键语音唤醒」 |
| **发图 / 粘贴截图 / 截屏** | 直接将图片拖入小人窗口、在输入框按 `Ctrl+V` 粘贴截图、点 **🖼️ 图片按钮**，或点 **📷 截屏按钮** |
| **口语定闹钟** | 直接发送「20分钟后提醒我休息」「下午3点提醒我开会」 |
| **导入新形象 / 礼物包** | 直接将 `.vrm` 或 `.voidpack` 文件拖入小人窗口，或在左上角 **⚙ 设置** 中操作 |
| **系统托盘控制** | 左键点击托盘图标切换显示/隐藏；右键菜单切换「总在最前」「开机自动启动」或「退出」 |

---

## 🗂️ 目录与架构总览

```
用户输入(文字/语音/图片/截屏) ─▶ AgentRuntime ─▶ CompanionBrain(Cloud / Ollama / Rule)
                                    │                         │
                                    ▼                         ▼
                             VOID BodyBridge        ConversationMemory + MemoryExtractor
                  ┌───────────┬─────┴──────┬─────────────┐          │
             分句预合成TTS  表情预设   VRMA/招牌动作   五元音频谱嘴型   ▼
                                                             SQLite (memory_fact)

LifeLoop(1s 心跳) ─▶ DriveEngine / AvatarFSM / RelationshipEngine(4阶关系) ─▶ 情绪基线与动作亲密度
DesktopContextMonitor(10s) ─▶ 前台窗口脱敏感知 + 后台音乐曲目识别 ─▶ AmbientRhythmDriver(听歌点头律动)
ReminderScheduler(1s) / SpecialDateGuard ─▶ 纪念日首启祝福 & 到点闹钟主动提醒
```

| 目录 / 模块 | 职责说明 |
|---|---|
| `apps/desktop/src/avatar/skins/VoidVrmSkin.tsx` | VOID 主场景：VRM 加载、每帧渲染管线（VRMA→步态→视线→头部倾角/音乐律动→表情→眨眼→口型→SpringBone）、空闲降频与休眠节能 |
| `apps/desktop/src/avatar/skins/useVoidCompanionExtras.ts` | 语音输入、免按键 VAD、多模态图片/截屏、定时提醒订阅、`.voidpack` 导出导入与文件拖拽 Hook |
| `apps/desktop/src/companion/` | 陪伴核心模块：设置中心、云端克隆语音（分句流水线预合成）、语音识别（SenseVoice + WebSpeech）、多模态看图、一键截屏、口语小闹钟、在场窗口/音乐感知、纪念日与关系阶段、`.voidpack` 加密打包、合规计时 |
| `apps/desktop/src/avatar/agent/` | 对话运行时、OpenAI 兼容/Ollama Provider（含 SSE 流式解析与 Vision 多模态）、五元音频谱口型、长期记忆提取器 |
| `apps/desktop/src-tauri/` | Rust 原生底座：透明置顶窗口、无锁 `WH_MOUSE_LL` 全局鼠标钩子、前台/音乐窗口枚举、点击穿透、托盘与开机自启、SQL/FS/HTTP 安全 Capabilities 与 CSP |
| `packages/runtime` | 生命内核：事件总线、`LifeLoop`、`DriveEngine`、`AvatarFSM`、`AutonomousScheduler`、`EmotionEngine`、`RelationshipEngine`、`BehaviorVM` |
| `packages/memory` | 持久化层：`MemoryStore` / `SQLiteStorageAdapter`（`user_profile` + `lifecycle_event` + `memory_fact`） |
| `packages/cognition` / `morphology` / `sensor` / `primitives` / `telemetry` | 主动思考引擎、肢体运动学、在场传感器、基础原语与遥测日志 |

---

## 🧪 测试与 CI 校验

本项目已配置 GitHub Actions CI（`.github/workflows/ci.yml`），每次 Push / PR 自动执行以下全量校验：

```bash
pnpm vitest run                              # 运行 packages 核心库全量单测
pnpm --filter desktop exec vitest run        # 运行 desktop 客户端全量单测 (270 tests)
pnpm --filter desktop exec tsc --noEmit      # TypeScript 类型检查
pnpm --filter desktop exec vite build        # 生产环境分包构建
node scripts/avatar/check-tauri-versions.mjs # 校验 Tauri npm 与 Rust crate 版本对齐
```
