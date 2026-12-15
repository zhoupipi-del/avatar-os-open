import { describe, expect, it, vi } from "vitest";
import {
  AmbientRhythmDriver,
  DesktopContextMonitor,
  ambientRhythmBus,
  classifyForegroundWindow,
  formatDesktopContextForPrompt,
  parseMusicWindowTitle,
} from "./desktop-context";
import {
  CloudAsrClient,
  CompanionSpeechInput,
  type SpeechRecognizerLike,
} from "./speech-input";
import {
  deriveRelationshipTier,
  findTodaySpecialDates,
  formatRelationshipTierForPrompt,
  hasGreetedSpecialDateToday,
  markSpecialDateGreetedToday,
  setLatestRelationshipState,
} from "./date-and-relationship";
import { buildChatSystemPrompt, buildProactivePersona } from "./persona";
import { CompanionSettingsStore, defaultSettingsFromEnv } from "./companion-settings";
import { NEUTRAL_RELATIONSHIP } from "@avatar-os/runtime";
import { splitSpeechIntoClauses, CompanionVoice, type PlayableAudio } from "./cloud-voice";
import {
  OpenAICompatibleProvider,
  consumeSseChatStream,
  extractStreamingSpeechPreview,
} from "../avatar/agent/openai-compatible-provider";
import { readImageFileAsAttachment } from "./vision-companion";
import { exportVoidPack, importVoidPack } from "./voidpack";
import { ReminderScheduler, parseNaturalReminder } from "./reminder-scheduler";
import { VadStateMachine, computeRmsEnergy } from "./vad-listener";
import { captureScreenAsAttachment, scaleDimensions } from "./screen-capture";
import { RealtimeVoiceSession, type RealtimeSocketLike } from "./realtime-voice";
import { WORKSHOP_PRESETS, extractCharaFromPng, parseCharacterCardJson } from "./character-card";
import { createDesktopMcpManager } from "./mcp-bridge";
import { MultiAvatarTheater } from "./multi-avatar-theater";
import { VectorMemoryStore } from "@avatar-os/memory";
import { parseSplatBuffer } from "../avatar/vrm/load-splat";
import { WebcamEmotionSensor } from "./webcam-emotion";
import type { BrowserTtsController } from "../avatar/agent/browser-tts-controller";

describe("方向 1 & 4：前台在场共情 + 背景音乐识别与律动", () => {
  it("将常见工作/娱乐窗口脱敏归类，绝不原样暴露文档标题", () => {
    expect(classifyForegroundWindow("年度总结终稿_v3.docx - WPS 文字")?.category).toBe("writing");
    expect(classifyForegroundWindow("VoidVrmSkin.tsx - avatar-os - Visual Studio Code")?.category).toBe("coding");
    expect(classifyForegroundWindow("【4K】周杰伦演唱会 - 哔哩哔哩")?.category).toBe("video");
    expect(classifyForegroundWindow("原神")?.category).toBe("gaming");
  });

  it("命中隐私/金融/密码/无痕关键词时强制丢弃，返回 null", () => {
    expect(classifyForegroundWindow("中国工商银行个人网银 - Google Chrome")).toBeNull();
    expect(classifyForegroundWindow("修改登录密码 - Microsoft Edge")).toBeNull();
    expect(classifyForegroundWindow("New Tab - InPrivate - Microsoft Edge")).toBeNull();
    expect(classifyForegroundWindow("1Password - Vault")).toBeNull();
    expect(classifyForegroundWindow("AvatarOS Kernel")).toBeNull();
  });

  it("识别正在播放曲目的音乐窗口，忽略暂停/主页态", () => {
    expect(parseMusicWindowTitle("网易云音乐")).toBeNull();
    expect(parseMusicWindowTitle("Spotify Free")).toBeNull();
    expect(parseMusicWindowTitle("晴天 - 周杰伦 - 网易云音乐")).toEqual({
      playing: true,
      player: "网易云音乐",
      track: "晴天 - 周杰伦",
    });
    expect(parseMusicWindowTitle("QQ音乐 - 七里香 - 周杰伦")).toEqual({
      playing: true,
      player: "QQ音乐",
      track: "七里香 - 周杰伦",
    });
  });

  it("DesktopContextMonitor 统计连续工作时长并联动 ambientRhythmBus", async () => {
    let now = 1_000_000;
    let sample = {
      foregroundTitle: "论文初稿.docx - Microsoft Word",
      musicTitle: "晴天 - 周杰伦 - 网易云音乐",
    };
    const monitor = new DesktopContextMonitor({
      sampleImpl: async () => sample,
      now: () => now,
    });
    const first = await monitor.poll();
    expect(first?.activity?.category).toBe("writing");
    expect(first?.continuousMinutes).toBe(0);
    expect(ambientRhythmBus.active).toBe(true);
    expect(ambientRhythmBus.track).toBe("晴天 - 周杰伦");

    now += 35 * 60_000;
    const second = await monitor.poll();
    expect(second?.continuousMinutes).toBe(35);
    const prompt = formatDesktopContextForPrompt(second);
    expect(prompt).toContain("已连续约 35 分钟");
    expect(prompt).toContain("晴天 - 周杰伦");
    monitor.stop();
    expect(ambientRhythmBus.active).toBe(false);
  });

  it("AmbientRhythmDriver 平滑淡入淡出，输出有界头部律动角", () => {
    const driver = new AmbientRhythmDriver(96);
    expect(driver.update(false, 0.033)).toBe(0);
    let maxAbs = 0;
    for (let i = 0; i < 60; i++) {
      const deg = driver.update(true, 1 / 30);
      maxAbs = Math.max(maxAbs, Math.abs(deg));
    }
    expect(maxAbs).toBeGreaterThan(1.0);
    expect(maxAbs).toBeLessThan(5.0);
    // 停止听歌后平滑归零
    for (let i = 0; i < 120; i++) {
      driver.update(false, 1 / 30);
    }
    expect(driver.update(false, 1 / 30)).toBe(0);
  });
});

describe("方向 2：双向语音输入（开口即打断 + 云端/浏览器双通道识别）", () => {
  it("CloudAsrClient 调用 OpenAI 兼容 /audio/transcriptions 并返回文本", async () => {
    const fetchImpl = vi.fn(
      async () => new Response(JSON.stringify({ text: "  今天有点累  " }), { status: 200 }),
    );
    const client = new CloudAsrClient({
      baseUrl: "https://api.siliconflow.cn/v1",
      apiKey: "sk-test",
      fetchImpl,
    });
    const text = await client.transcribe(new Blob([new Uint8Array([1, 2, 3])], { type: "audio/webm" }));
    expect(text).toBe("今天有点累");
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.siliconflow.cn/v1/audio/transcriptions");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer sk-test");
  });

  it("按下语音键瞬间立即触发 onInterrupt 打断上一轮回复，录完自动转写回调 onFinal", async () => {
    const onInterrupt = vi.fn();
    const onFinal = vi.fn();
    const onStateChange = vi.fn();
    const input = new CompanionSpeechInput({
      getSettings: () => ({
        voiceApiKey: "sk-voice",
        voiceBaseUrl: "https://api.siliconflow.cn/v1",
        cloudApiKey: "",
        cloudBaseUrl: "",
      }),
      onInterrupt,
      fetchImpl: async () => new Response(JSON.stringify({ text: "帮我唱首歌" }), { status: 200 }),
      startRecorder: async () => ({
        stop: async () => new Blob([new Uint8Array([9, 8, 7])], { type: "audio/webm" }),
        cancel: () => {},
      }),
    });

    await input.toggle({ onFinal, onStateChange });
    expect(onInterrupt).toHaveBeenCalledOnce();
    expect(input.getState()).toBe("listening");

    await input.toggle({ onFinal, onStateChange });
    expect(input.getState()).toBe("idle");
    expect(onFinal).toHaveBeenCalledWith("帮我唱首歌");
  });

  it("无语音 Key 时自动降级到浏览器 SpeechRecognition，支持实时 interim 与最终结果", async () => {
    let recInstance: SpeechRecognizerLike | null = null;
    const onInterim = vi.fn();
    const onFinal = vi.fn();
    const input = new CompanionSpeechInput({
      getSettings: () => ({
        voiceApiKey: "",
        voiceBaseUrl: "",
        cloudApiKey: "",
        cloudBaseUrl: "",
      }),
      createRecognizer: () => {
        recInstance = {
          lang: "",
          interimResults: false,
          continuous: false,
          onresult: null,
          onerror: null,
          onend: null,
          start: vi.fn(),
          stop: vi.fn(),
          abort: vi.fn(),
        };
        return recInstance;
      },
    });

    await input.start({ onInterim, onFinal });
    expect(input.getState()).toBe("listening");
    recInstance!.onresult?.({
      results: [Object.assign([{ transcript: "晚安" }], { isFinal: false })],
    });
    expect(onInterim).toHaveBeenCalledWith("晚安");

    recInstance!.onresult?.({
      results: [Object.assign([{ transcript: "晚安啦" }], { isFinal: true })],
    });
    expect(onFinal).toHaveBeenCalledWith("晚安啦");
    expect(input.getState()).toBe("idle");
  });
});

describe("方向 3：重要纪念日主动提醒 + 长期关系阶段演进", () => {
  it("识别与今天匹配的重要日期（M月D日 / MM-DD / 每周X）并注入系统提示词", () => {
    const today = new Date(2026, 9, 6, 9, 30); // 2026-10-06 星期二
    const facts = [
      "她的生日是10月6日",
      "她喜欢喝热可可",
      "每周二下午有部门例会",
      "12月25日去旅行",
    ];
    const matched = findTodaySpecialDates(facts, today);
    expect(matched).toEqual(["她的生日是10月6日", "每周二下午有部门例会"]);

    const prompt = buildChatSystemPrompt(defaultSettingsFromEnv(), today, "你是 VOID", facts);
    expect(prompt).toContain("今日特别日子提醒");
    expect(prompt).toContain("她的生日是10月6日");
  });

  it("每日纪念日主动祝福防重：同一自然日只标记触发一次", () => {
    const mem: Record<string, string> = {};
    const fakeStorage = {
      getItem: (k: string) => mem[k] ?? null,
      setItem: (k: string, v: string) => {
        mem[k] = v;
      },
    };
    const d1 = new Date(2026, 9, 6, 10, 0);
    const d2 = new Date(2026, 9, 7, 10, 0);
    expect(hasGreetedSpecialDateToday(d1, fakeStorage)).toBe(false);
    markSpecialDateGreetedToday(d1, fakeStorage);
    expect(hasGreetedSpecialDateToday(d1, fakeStorage)).toBe(true);
    expect(hasGreetedSpecialDateToday(d2, fakeStorage)).toBe(false);
  });

  it("关系阶段从初识演进到深厚羁绊，提升空闲动作倍率并注入提示词", () => {
    expect(deriveRelationshipTier(NEUTRAL_RELATIONSHIP).tier).toBe("initial");
    expect(formatRelationshipTierForPrompt(NEUTRAL_RELATIONSHIP)).toBe("");

    const warming = deriveRelationshipTier({
      ...NEUTRAL_RELATIONSHIP,
      interactionCount: 5,
      familiarity: 0.15,
    });
    expect(warming.tier).toBe("warming");

    const attached = deriveRelationshipTier({
      ...NEUTRAL_RELATIONSHIP,
      familiarity: 0.8,
      relationalTrust: 0.75,
      attachment: 0.6,
      activeDays: 20,
      interactionCount: 60,
    });
    expect(attached.tier).toBe("attached");
    expect(attached.idleMotionMultiplier).toBeGreaterThan(1.3);

    setLatestRelationshipState({
      ...NEUTRAL_RELATIONSHIP,
      familiarity: 0.8,
      relationalTrust: 0.75,
      attachment: 0.6,
      activeDays: 20,
      interactionCount: 60,
    });
    try {
      const proactive = buildProactivePersona(defaultSettingsFromEnv(), new Date(), "你是 VOID");
      expect(proactive).toContain("深厚羁绊");
    } finally {
      setLatestRelationshipState(null);
    }
  });
});

describe("优先级 1：流式 LLM 增量提取 + 分句流水线 TTS 预合成", () => {
  it("splitSpeechIntoClauses 对短句保持单段，对长多句按标点切分以便首句快出声", () => {
    expect(splitSpeechIntoClauses("你好呀")).toEqual(["你好呀"]);
    const clauses = splitSpeechIntoClauses("今天工作辛苦啦！快去喝杯温水，早点休息吧。");
    expect(clauses).toEqual(["今天工作辛苦啦！", "快去喝杯温水，早点休息吧。"]);
  });

  it("CompanionVoice 对长回复并行预合成各分句并无缝连播", async () => {
    const fetchedInputs: string[] = [];
    const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { input?: string };
      fetchedInputs.push(body.input ?? "");
      return new Response(new Blob([new Uint8Array([1, 2, 3])], { type: "audio/mpeg" }), { status: 200 });
    });

    const createdAudios: Array<{ fire: (t: string) => void }> = [];
    const createAudio = () => {
      const listeners: Record<string, Array<() => void>> = {};
      const a = {
        volume: 1,
        play: vi.fn(async () => {}),
        pause: vi.fn(),
        addEventListener: (t: string, l: () => void) => {
          (listeners[t] ??= []).push(l);
        },
        fire: (t: string) => (listeners[t] ?? []).forEach((l) => l()),
      };
      createdAudios.push(a);
      return a as unknown as PlayableAudio;
    };

    const tts = {
      speak: vi.fn(() => true),
      cancel: vi.fn(),
      getStatus: () => ({ available: true, enabled: true, speaking: false, pending: false, voiceName: null, lang: "zh-CN" }),
      getVoiceParams: () => ({ rate: 1, pitch: 1, volume: 0.8 }),
    } as unknown as BrowserTtsController;

    const voice = new CompanionVoice({
      browserTts: tts,
      getSettings: () => ({
        voiceMode: "clone",
        voiceBaseUrl: "https://api.siliconflow.cn/v1",
        voiceApiKey: "sk-voice",
        voiceModel: "FunAudioLLM/CosyVoice2-0.5B",
        voiceId: "speech:me:1",
      }),
      fetchImpl: fetchImpl as unknown as typeof fetch,
      createAudio,
      createObjectUrl: () => "blob:seg",
      revokeObjectUrl: () => {},
    });

    const onStart = vi.fn();
    const onEnd = vi.fn();
    await voice.speak("今天加班太晚了！快去洗个热水澡好好睡一觉吧。", { onStart, onEnd });
    // 两个分句在后台并行发起预合成
    expect(fetchedInputs).toEqual(["今天加班太晚了！", "快去洗个热水澡好好睡一觉吧。"]);
    expect(createdAudios).toHaveLength(1);
    createdAudios[0]!.fire("playing");
    expect(onStart).toHaveBeenCalledOnce();
    expect(onEnd).not.toHaveBeenCalled();

    // 首句播完自动无缝切入第二句，直到第二句播完才触发 onEnd
    createdAudios[0]!.fire("ended");
    await new Promise((r) => setTimeout(r, 10));
    expect(createdAudios).toHaveLength(2);
    createdAudios[1]!.fire("playing");
    createdAudios[1]!.fire("ended");
    expect(onStart).toHaveBeenCalledOnce();
    expect(onEnd).toHaveBeenCalledOnce();
  });

  it("consumeSseChatStream 从 SSE 流中增量解析 speech 字段预览", async () => {
    expect(extractStreamingSpeechPreview('{"speech":"正在想你')).toBe("正在想你");
    const chunks = [
      'data: {"choices":[{"delta":{"content":"{\\"speech\\":\\"你好"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"呀，今天心情怎么样？\\",\\"intent\\":{\\"type\\":\\"GREET\\"}}"}}]}\n\n',
      "data: [DONE]\n\n",
    ];
    const enc = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        chunks.forEach((c) => controller.enqueue(enc.encode(c)));
        controller.close();
      },
    });
    const deltas: string[] = [];
    const full = await consumeSseChatStream(stream, undefined, (preview) => deltas.push(preview));
    expect(deltas[0]).toBe("你好");
    expect(deltas[deltas.length - 1]).toBe("你好呀，今天心情怎么样？");
    expect(JSON.parse(full).speech).toBe("你好呀，今天心情怎么样？");
  });
});

describe("优先级 2：多模态看图（图片读取校验 + Vision 消息结构）", () => {
  it("readImageFileAsAttachment 校验图片格式并编码为 Data URL", async () => {
    const file = Object.assign(new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" }), {
      name: "dinner.png",
    });
    const att = await readImageFileAsAttachment(file);
    expect(att.mimeType).toBe("image/png");
    expect(att.fileName).toBe("dinner.png");
    expect(att.dataUrl.startsWith("data:image/png;base64,")).toBe(true);

    const bad = Object.assign(new Blob(["abc"], { type: "text/plain" }), { name: "note.txt" });
    await expect(readImageFileAsAttachment(bad)).rejects.toThrow("只支持 PNG");
  });

  it("OpenAICompatibleProvider 在附带 imageDataUrl 时发送多模态 image_url 数组", async () => {
    let sentBody: Record<string, unknown> = {};
    const provider = new OpenAICompatibleProvider({
      baseUrl: "https://api.deepseek.com",
      apiKey: "sk-test",
      model: "qwen-vl-plus",
      fetchImpl: async (_input, init) => {
        sentBody = JSON.parse(String(init?.body ?? "{}"));
        return new Response(
          JSON.stringify({ choices: [{ message: { content: '{"speech":"看起来很好吃！"}' } }] }),
          { status: 200 },
        );
      },
    });
    await provider.complete("sys", "看看我吃的什么", [], undefined, {
      imageDataUrl: "data:image/png;base64,AAAA",
    });
    const messages = sentBody.messages as Array<{ role: string; content: unknown }>;
    const userMsg = messages[messages.length - 1]!;
    expect(Array.isArray(userMsg.content)).toBe(true);
    expect(userMsg.content).toEqual([
      { type: "text", text: "看看我吃的什么" },
      { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } },
    ]);
  });
});

describe("优先级 3：.voidpack 加密礼物包导出与导入（防明文泄露 Key + 免重编译送人）", () => {
  it("加密导出 .voidpack 时二进制中不含明文 sk- Key，导入后完整恢复配置与 VRM 模型并启用锁定", async () => {
    const settings = {
      ...defaultSettingsFromEnv(),
      brainMode: "cloud" as const,
      cloudApiKey: "sk-super-secret-deepseek-key-99999",
      voiceApiKey: "sk-super-secret-voice-key-88888",
      companionName: "阿杰",
      userNickname: "丫头",
      personaText: "我是阿杰的数字分身",
    };
    const fakeVrm = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 1, 2, 3, 4]);
    const packed = await exportVoidPack({
      settings,
      lockOnImport: true,
      vrmBytes: fakeVrm,
      vrmFileName: "ajie.vrm",
    });

    // 确保打包后的二进制文件中搜不到明文 API Key
    const rawAscii = new TextDecoder().decode(packed);
    expect(rawAscii).toContain("VOIDPACK");
    expect(rawAscii).not.toContain("sk-super-secret-deepseek-key-99999");
    expect(rawAscii).not.toContain("sk-super-secret-voice-key-88888");

    const unpacked = await importVoidPack(packed);
    expect(unpacked.manifest.lockOnImport).toBe(true);
    expect(unpacked.manifest.vrmFileName).toBe("ajie.vrm");
    expect(unpacked.manifest.settings.cloudApiKey).toBe("sk-super-secret-deepseek-key-99999");
    expect(unpacked.manifest.settings.companionName).toBe("阿杰");
    expect(Array.from(unpacked.vrmBytes ?? [])).toEqual(Array.from(fakeVrm));

    // 导入到 CompanionSettingsStore 后自动进入锁定态，且保留导入的配置值
    const store = new CompanionSettingsStore(defaultSettingsFromEnv(), null, false);
    expect(store.isLocked()).toBe(false);
    store.applyGiftSettings(unpacked.manifest.settings, unpacked.manifest.lockOnImport);
    expect(store.isLocked()).toBe(true);
    expect(store.get().companionName).toBe("阿杰");
    expect(store.get().cloudApiKey).toBe("sk-super-secret-deepseek-key-99999");
  });
});

describe("后续迭代 1~4：流式首句预热命中 + 口语小闹钟 + 免按键 VAD + 一键截屏", () => {
  it("流式阶段 prefetchFirstClauseFromStream 预热首句后，speak 直接复用缓存不重复发请求", async () => {
    const fetchedInputs: string[] = [];
    const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { input?: string };
      fetchedInputs.push(body.input ?? "");
      return new Response(new Blob([new Uint8Array([1, 2, 3])], { type: "audio/mpeg" }), { status: 200 });
    });

    const tts = {
      speak: vi.fn(() => true),
      cancel: vi.fn(),
      getStatus: () => ({ available: true, enabled: true, speaking: false, pending: false, voiceName: null, lang: "zh-CN" }),
      getVoiceParams: () => ({ rate: 1, pitch: 1, volume: 0.8 }),
    } as unknown as BrowserTtsController;

    const voice = new CompanionVoice({
      browserTts: tts,
      getSettings: () => ({
        voiceMode: "clone",
        voiceBaseUrl: "https://api.siliconflow.cn/v1",
        voiceApiKey: "sk-voice",
        voiceModel: "FunAudioLLM/CosyVoice2-0.5B",
        voiceId: "speech:me:1",
      }),
      fetchImpl: fetchImpl as unknown as typeof fetch,
      createAudio: () =>
        ({
          volume: 1,
          play: async () => {},
          pause: () => {},
          addEventListener: () => {},
        }) as unknown as PlayableAudio,
      createObjectUrl: () => "blob:seg",
      revokeObjectUrl: () => {},
    });

    // 模拟 LLM 流式刚输出完第一分句和第二个字时触发预热
    expect(voice.prefetchFirstClauseFromStream("今天工作辛苦啦！快去")).toBe(true);
    expect(fetchedInputs).toEqual(["今天工作辛苦啦！"]);

    // 随后整句生成完毕调用 speak，首句命中缓存不会再次请求，仅请求第二分句
    await voice.speak("今天工作辛苦啦！快去喝杯温水，早点休息吧。");
    expect(fetchedInputs).toEqual(["今天工作辛苦啦！", "快去喝杯温水，早点休息吧。"]);
  });

  it("parseNaturalReminder 与 ReminderScheduler 支持相对/绝对时间提醒并持久化触发", () => {
    const base = new Date(2026, 9, 6, 14, 0, 0); // 14:00
    const r1 = parseNaturalReminder("20分钟后提醒我把汤关火", base);
    expect(r1?.taskText).toBe("把汤关火");
    expect(r1?.delayMs).toBe(20 * 60_000);

    const r2 = parseNaturalReminder("半小时后喊我休息一下", base);
    expect(r2?.taskText).toBe("休息一下");
    expect(r2?.delayMs).toBe(30 * 60_000);

    const r3 = parseNaturalReminder("下午3点半提醒我开周会", base);
    expect(r3?.taskText).toBe("开周会");
    expect(r3?.delayMs).toBe(90 * 60_000);

    let now = base.getTime();
    const store: Record<string, string> = {};
    const triggered: string[] = [];
    const scheduler = new ReminderScheduler({
      now: () => now,
      storage: {
        getItem: (k) => store[k] ?? null,
        setItem: (k, v) => {
          store[k] = v;
        },
      },
      onTrigger: (rem) => triggered.push(rem.taskText),
    });

    scheduler.scheduleFromTurn("10分钟后提醒我喝水");
    expect(scheduler.list()).toHaveLength(1);
    now += 5 * 60_000;
    expect(scheduler.tick()).toHaveLength(0);
    now += 5 * 60_000;
    expect(scheduler.tick()).toHaveLength(1);
    expect(triggered).toEqual(["喝水"]);
    expect(scheduler.list()).toHaveLength(0);
  });

  it("VadStateMachine 过滤短促噪声、检测连续人声开口与静音收尾，并在播音时防自激回声", () => {
    expect(computeRmsEnergy([0, 0, 0])).toBe(0);
    expect(computeRmsEnergy([0.5, -0.5])).toBeCloseTo(0.5);

    let suppressed = false;
    const onStart = vi.fn();
    const onEnd = vi.fn();
    const vad = new VadStateMachine({
      speechThreshold: 0.04,
      silenceThreshold: 0.02,
      minSpeechMs: 200,
      maxSilenceMs: 600,
      isSuppressed: () => suppressed,
      onSpeechStart: onStart,
      onSpeechEnd: onEnd,
    });

    // 短促敲击（仅 100ms）不触发开口
    vad.step(0.08, 100);
    vad.step(0.005, 100);
    expect(onStart).not.toHaveBeenCalled();

    // 连续说话满 240ms → 触发 onSpeechStart
    vad.step(0.06, 120);
    vad.step(0.06, 120);
    expect(onStart).toHaveBeenCalledOnce();
    expect(vad.isSpeaking()).toBe(true);

    // 连续静音满 600ms → 触发 onSpeechEnd
    vad.step(0.005, 300);
    expect(onEnd).not.toHaveBeenCalled();
    vad.step(0.005, 300);
    expect(onEnd).toHaveBeenCalledOnce();
    expect(vad.isSpeaking()).toBe(false);

    // 自身播音（suppressed=true）时绝不误唤醒
    suppressed = true;
    vad.step(0.1, 300);
    expect(onStart).toHaveBeenCalledOnce();
  });

  it("captureScreenAsAttachment 等比缩放并封装屏幕截图为 VisionAttachment", async () => {
    expect(scaleDimensions(2560, 1440, 1280)).toEqual({ width: 1280, height: 720 });
    expect(scaleDimensions(800, 600, 1280)).toEqual({ width: 800, height: 600 });

    const att = await captureScreenAsAttachment({
      captureBlobImpl: async () => new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: "image/jpeg" }),
    });
    expect(att.fileName).toBe("screen-capture.jpg");
    expect(att.mimeType).toBe("image/jpeg");
    expect(att.dataUrl.startsWith("data:image/jpeg;base64,")).toBe(true);
  });
});

describe("拓展方向 1~4：全双工实时语音 + 酒馆角色卡 + OS自动化MCP + 多角色小剧场", () => {
  it("RealtimeVoiceSession 支持 WebSocket 会话建连、字幕增量与打断回调", () => {
    let socket!: RealtimeSocketLike & { sent: string[] };
    const transcripts: string[] = [];
    const onSpeechStart = vi.fn();

    const session = new RealtimeVoiceSession({
      wsUrl: "wss://api.example.com/v1/realtime",
      createSocket: () => {
        socket = {
          readyState: 1,
          sent: [],
          onopen: null,
          onmessage: null,
          onerror: null,
          onclose: null,
          send: (d) => socket.sent.push(d),
          close: vi.fn(),
        };
        return socket;
      },
      onTranscriptDelta: (d) => transcripts.push(d),
      onUserSpeechStarted: onSpeechStart,
    });

    session.connect();
    socket.onopen?.();
    expect(session.getState()).toBe("connected");
    expect(JSON.parse(socket.sent[0]!).type).toBe("session.update");

    socket.onmessage?.({ data: JSON.stringify({ type: "input_audio_buffer.speech_started" }) });
    expect(onSpeechStart).toHaveBeenCalledOnce();

    socket.onmessage?.({ data: JSON.stringify({ type: "response.audio_transcript.delta", delta: "你好呀" }) });
    expect(transcripts).toEqual(["你好呀"]);

    session.sendTextMessage("晚上好");
    expect(JSON.parse(socket.sent[1]!).type).toBe("conversation.item.create");
    session.disconnect();
    expect(session.getState()).toBe("disconnected");
  });

  it("parseCharacterCardJson 与 extractCharaFromPng 解析标准酒馆角色卡", () => {
    const card = parseCharacterCardJson({
      spec: "chara_card_v2",
      data: {
        name: "小铃",
        description: "住在桌面上的元气助手",
        personality: "开朗热情",
        first_mes: "早安！今天也要加油哦~",
      },
    });
    expect(card.name).toBe("小铃");
    expect(card.personaText).toContain("住在桌面上的元气助手");
    expect(card.firstMessage).toBe("早安！今天也要加油哦~");
    expect(WORKSHOP_PRESETS.length).toBeGreaterThanOrEqual(2);

    // 构造一个包含 tEXt("chara") 块的最小合法 PNG 二进制
    const jsonB64 = Buffer.from(JSON.stringify({ name: "铃音", description: "测试角色" }), "utf8").toString("base64");
    const textData = Buffer.concat([Buffer.from("chara\0", "latin1"), Buffer.from(jsonB64, "latin1")]);
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32BE(textData.length, 0);
    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      lenBuf,
      Buffer.from("tEXt", "latin1"),
      textData,
      Buffer.alloc(4), // CRC
    ]);
    const extracted = extractCharaFromPng(new Uint8Array(png));
    expect(extracted.name).toBe("铃音");
    expect(extracted.personaText).toBe("测试角色");
  });

  it("OS 自动化 MCP 工具：open_url_safe 严格拦截非 http(s) 协议", async () => {
    const mgr = createDesktopMcpManager();
    const names = mgr.listTools().map((t) => t.name);
    expect(names).toContain("clipboard_read");
    expect(names).toContain("clipboard_write");
    expect(names).toContain("open_url_safe");

    const blocked = await mgr.callTool("open_url_safe", { url: "javascript:alert(1)" });
    expect(blocked.content[0]?.text).toContain("安全拦截");

    const okRes = await mgr.callTool("open_url_safe", { url: "https://github.com/zhoupipi-del/avatar-os-open" });
    expect(okRes.content[0]?.text).toContain("https://github.com/zhoupipi-del/avatar-os-open");
  });

  it("MultiAvatarTheater 在开启后对主角色发言产生捧哏反应并遵守冷却期", () => {
    const theater = new MultiAvatarTheater();
    expect(theater.reactToMainSpeech("今天好累呀", 100_000)).toBeNull();

    theater.setConfig({ enabled: true, peerName: "小团子", peerEmoji: "🐣" });
    const b1 = theater.reactToMainSpeech("今天加班好累呀", 100_000);
    expect(b1?.peerName).toBe("小团子");
    expect(b1?.text.length).toBeGreaterThan(0);

    // 冷却期内不连续刷屏
    expect(theater.reactToMainSpeech("太开心了", 105_000)).toBeNull();
    // 冷却期过后正常接话
    expect(theater.reactToMainSpeech("太开心了", 130_000)).not.toBeNull();
  });
});

describe("前沿 3 项：本地向量记忆 + 3DGS(.splat)解析 + 摄像头情绪感知", () => {
  it("VectorMemoryStore 支持零依赖中文语义相似度检索", async () => {
    const vecStore = new VectorMemoryStore();
    await vecStore.upsert("m1", "她喜欢在周末喝热拿铁", "preference");
    await vecStore.upsert("m2", "她养了一只叫汤圆的橘猫", "people");
    await vecStore.upsert("m3", "下周三下午三点有项目评审", "event");

    const hits = await vecStore.search("周末想喝拿铁咖啡", 2, 0.1);
    expect(hits.length).toBeGreaterThanOrEqual(1);
    expect(hits[0]?.id).toBe("m1");
  });

  it("parseSplatBuffer 解析 32 字节标准 .splat 高斯点云二进制", () => {
    const buf = new ArrayBuffer(64); // 2 个高斯点
    const view = new DataView(buf);
    view.setFloat32(0, 1.5, true);
    view.setFloat32(4, -2.0, true);
    view.setFloat32(8, 0.5, true);
    view.setUint8(24, 255);
    view.setUint8(25, 128);
    view.setUint8(26, 0);

    const points = parseSplatBuffer(buf);
    expect(points.name).toBe("VOID_SPLAT");
    expect(points.geometry.getAttribute("position").count).toBe(2);
  });

  it("WebcamEmotionSensor 纯本地分析帧间活跃度推导 active / calm / tired", () => {
    const sensor = new WebcamEmotionSensor();
    const f1 = new Uint8Array([10, 10, 10, 10]);
    const f2 = new Uint8Array([200, 200, 200, 200]); // 大幅运动
    expect(sensor.analyzeLumaFrame(f1, 1000)).toBe("active");
    expect(sensor.analyzeLumaFrame(f2, 2000)).toBe("active");
    // 静止未超 15 分钟 → calm
    expect(sensor.analyzeLumaFrame(f2, 5000)).toBe("calm");
    // 静止超 15 分钟 → tired
    expect(sensor.analyzeLumaFrame(f2, 2000 + 16 * 60_000)).toBe("tired");
  });
});

