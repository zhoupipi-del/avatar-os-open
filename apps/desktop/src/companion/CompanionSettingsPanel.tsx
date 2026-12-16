/**
 * 陪伴设置面板（⚙ 抽屉内）：大脑来源 / API Key / 人设 / 声音 / 主动陪伴。
 * 锁定模式（VITE_COMPANION_LOCK_SETTINGS=true）下只显示主动陪伴开关，Key 与人设不可见。
 */
import { useState } from "react";
import {
  CLOUD_PRESETS,
  VOICE_DEFAULTS,
  companionSettings,
  type BrainMode,
  type CloudPresetId,
  type VoiceMode,
} from "./companion-settings";
import { uploadVoiceSample } from "./cloud-voice";
import type { ModelHealth } from "../avatar/model-health";
import type { CustomAvatarMeta } from "../avatar/custom-avatar-store";
import { localFetch } from "../platform/local-fetch";
import { useCompanionSettings } from "./useCompanionSettings";
import { bundledPersona, hasLocalPersonaFile } from "./persona";
import type { BrainStatus } from "../avatar/agent/json-llm-brain";
import type { FactCategory, MemoryFact } from "@avatar-os/memory";
import {
  REGULATION_NAME,
  REGULATION_EFFECTIVE_DATE,
  hasSeenFirstUseHint,
  markFirstUseHintSeen,
} from "./compliance";
import { deriveRelationshipTier, getLatestRelationshipState } from "./date-and-relationship";
import { desktopContextMonitor } from "./desktop-context";
import type { ScheduledReminder } from "./reminder-scheduler";
import { CompanionDashboard } from "./CompanionDashboard";
import { t, getSupportedLocales, type Locale } from "../i18n";
import {
  WORKSHOP_PRESETS,
  extractCharaFromPng,
  parseCharacterCardJson,
} from "./character-card";
import { multiAvatarTheater } from "./multi-avatar-theater";
import { WebcamEmotionSensor } from "./webcam-emotion";

/** 事实分类 → 中文标签（"她记得的事"列表里用） */
const CATEGORY_LABELS: Record<FactCategory, string> = {
  name: "名字",
  preference: "喜好",
  schedule: "作息",
  people: "关系",
  work: "工作",
  health: "健康",
  event: "约定",
  other: "其他",
};

export interface CompanionSettingsPanelProps {
  /** 触发重新探测（测试连接），返回最新状态 */
  readonly onTestConnection: () => Promise<BrainStatus | null>;
  readonly memoryCount: number;
  readonly onClearMemory: () => void;
  /** 用当前声音设置试听一句（失败时 reject，带可读原因） */
  readonly onPreviewVoice?: (text: string) => Promise<void>;
  /** 形象（3D 模型）导入 / 恢复 / 体检结果 */
  readonly model?: ModelSectionProps;
  /** 长期记忆事实列表（大模型从聊天提炼的"关于她的事"） */
  readonly facts: MemoryFact[];
  /** 删除单条事实 */
  readonly onDeleteFact: (id: number) => void;
  /** 清空全部事实 */
  readonly onClearFacts: () => void;
  /** 退出入口（合规要求可随时退出） */
  readonly onExit?: () => void;
  /** 连续使用已达 2 小时，需弹出健康提醒 */
  readonly showLongSessionHint: boolean;
  /** 用户看过 2 小时提醒后，父级据此重置计时 */
  readonly onAckLongSession?: () => void;
  /** 导出/导入加密 .voidpack 专属陪伴礼物包（免重编译送人） */
  readonly onExportVoidPack?: () => Promise<string>;
  readonly onImportVoidPack?: (file: File) => Promise<string>;
  /** 免按键语音唤醒（VAD 常驻轻听） */
  readonly handsFreeVad?: boolean;
  readonly onToggleHandsFreeVad?: (enabled: boolean) => void;
  /** 待触发的定时提醒 / 小闹钟列表 */
  readonly reminders?: readonly ScheduledReminder[];
  readonly onRemoveReminder?: (id: string) => void;
}

export interface ModelSectionProps {
  readonly meta: CustomAvatarMeta | null;
  readonly health: ModelHealth | null;
  readonly notice: string | null;
  readonly onImport: (file: File) => Promise<ModelHealth>;
  readonly onReset: () => Promise<void>;
}

export function CompanionSettingsPanel({
  onTestConnection,
  memoryCount,
  onClearMemory,
  onPreviewVoice,
  model,
  facts,
  onDeleteFact,
  onClearFacts,
  onExit,
  showLongSessionHint,
  onAckLongSession,
  onExportVoidPack,
  onImportVoidPack,
  handsFreeVad = false,
  onToggleHandsFreeVad,
  reminders = [],
  onRemoveReminder,
}: CompanionSettingsPanelProps) {
  const s = useCompanionSettings();
  const locked = companionSettings.isLocked();
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [personaDraft, setPersonaDraft] = useState<string | null>(null);
  const [confirmClearFacts, setConfirmClearFacts] = useState(false);
  const [firstUseSeen, setFirstUseSeen] = useState<boolean>(hasSeenFirstUseHint());

  const update = companionSettings.update.bind(companionSettings);
  const personaValue = personaDraft ?? (s.personaText || bundledPersona());

  async function test() {
    setTesting(true);
    setTestResult(null);
    try {
      const st = await onTestConnection();
      setTestResult(
        !st
          ? "大脑还没准备好，稍后再试"
          : st.source === "llm"
            ? `✅ 已连接 ${st.provider}`
            : `⚠️ ${st.lastError ?? "连接失败"}`,
      );
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="companion-settings">
      {!locked && model ? <ModelSection {...model} /> : null}
      {!locked ? (
        <section className="companion-settings__card">
          <h4>大脑</h4>
          <label className="companion-settings__field">
            <span>来源</span>
            <select value={s.brainMode} onChange={(e) => update({ brainMode: e.currentTarget.value as BrainMode })}>
              <option value="cloud">云端大模型（推荐）</option>
              <option value="ollama">本机 Ollama</option>
              <option value="rule">离线（固定回复）</option>
            </select>
          </label>

          {s.brainMode === "cloud" ? (
            <>
              <label className="companion-settings__field">
                <span>厂商</span>
                <select
                  value={s.cloudPreset}
                  onChange={(e) => companionSettings.applyPreset(e.currentTarget.value as CloudPresetId)}
                >
                  {Object.values(CLOUD_PRESETS).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="companion-settings__field">
                <span>API Key</span>
                <span className="companion-settings__inline">
                  <input
                    type={showKey ? "text" : "password"}
                    value={s.cloudApiKey}
                    placeholder="sk-..."
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(e) => update({ cloudApiKey: e.currentTarget.value.trim() })}
                  />
                  <button type="button" onClick={() => setShowKey((v) => !v)}>
                    {showKey ? "隐藏" : "显示"}
                  </button>
                </span>
              </label>
              <label className="companion-settings__field">
                <span>模型</span>
                <input value={s.cloudModel} spellCheck={false} onChange={(e) => update({ cloudModel: e.currentTarget.value })} />
              </label>
              <label className="companion-settings__field">
                <span>接口地址</span>
                <input value={s.cloudBaseUrl} spellCheck={false} onChange={(e) => update({ cloudBaseUrl: e.currentTarget.value })} />
              </label>
              {CLOUD_PRESETS[s.cloudPreset]?.keyUrl ? (
                <small className="companion-settings__hint">Key 在 {CLOUD_PRESETS[s.cloudPreset].keyUrl} 申请</small>
              ) : null}
            </>
          ) : null}

          {s.brainMode === "ollama" ? (
            <>
              <label className="companion-settings__field">
                <span>地址</span>
                <input value={s.ollamaEndpoint} spellCheck={false} onChange={(e) => update({ ollamaEndpoint: e.currentTarget.value })} />
              </label>
              <label className="companion-settings__field">
                <span>模型</span>
                <input value={s.ollamaModel} spellCheck={false} onChange={(e) => update({ ollamaModel: e.currentTarget.value })} />
              </label>
            </>
          ) : null}

          {s.brainMode !== "rule" ? (
            <div className="companion-settings__row">
              <button type="button" disabled={testing} onClick={() => void test()}>
                {testing ? "连接中…" : "测试连接"}
              </button>
              {testResult ? <small>{testResult}</small> : null}
            </div>
          ) : null}
        </section>
      ) : null}

      {!locked ? (
        <section className="companion-settings__card">
          <h4>人设</h4>
          <label className="companion-settings__field">
            <span>名字</span>
            <input value={s.companionName} placeholder="你的名字 / 昵称" onChange={(e) => update({ companionName: e.currentTarget.value })} />
          </label>
          <label className="companion-settings__field">
            <span>称呼她</span>
            <input value={s.userNickname} placeholder="例：宝" onChange={(e) => update({ userNickname: e.currentTarget.value })} />
          </label>
          <label className="companion-settings__field companion-settings__field--block">
            <span>
              人设
              <small>（{s.personaText ? "已自定义" : hasLocalPersonaFile() ? "来自 persona.local.md" : "模板，请修改"}）</small>
            </span>
            <textarea
              rows={8}
              value={personaValue}
              onChange={(e) => setPersonaDraft(e.currentTarget.value)}
              onBlur={() => {
                if (personaDraft === null) return;
                update({ personaText: personaDraft.trim() === bundledPersona().trim() ? "" : personaDraft });
                setPersonaDraft(null);
              }}
            />
          </label>
          {s.personaText ? (
            <div className="companion-settings__row">
              <button
                type="button"
                onClick={() => {
                  setPersonaDraft(null);
                  update({ personaText: "" });
                }}
              >
                恢复默认人设
              </button>
            </div>
          ) : null}
        </section>
      ) : null}

      {!locked ? <VoiceSection onPreviewVoice={onPreviewVoice} /> : null}

      <section className="companion-settings__card">
        <h4>主动陪伴</h4>
        <label className="companion-settings__check">
          <input
            type="checkbox"
            checked={s.proactiveEnabled}
            onChange={(e) => update({ proactiveEnabled: e.currentTarget.checked })}
          />
          <span>她在电脑前、一阵没聊天时，主动说句话</span>
        </label>
        <label className="companion-settings__check">
          <input
            type="checkbox"
            checked={s.idleActivityEnabled}
            onChange={(e) => update({ idleActivityEnabled: e.currentTarget.checked })}
          />
          <span>闲着时在桌面上走走、做招牌动作、听歌时跟着轻轻点头</span>
        </label>
        {onToggleHandsFreeVad ? (
          <label className="companion-settings__check">
            <input
              type="checkbox"
              checked={handsFreeVad}
              onChange={(e) => onToggleHandsFreeVad(e.currentTarget.checked)}
            />
            <span>免按键语音唤醒（对着麦克风开口即可对话，无需每次点按钮）</span>
          </label>
        ) : null}
        <label className="companion-settings__field">
          <span>最多每</span>
          <span className="companion-settings__inline">
            <input
              type="number"
              min={5}
              max={1440}
              value={s.proactiveIntervalMin}
              onChange={(e) => update({ proactiveIntervalMin: Number(e.currentTarget.value) })}
            />
            <em>分钟一次</em>
          </span>
        </label>
        <label className="companion-settings__field">
          <span>安静时段</span>
          <span className="companion-settings__inline">
            <HourSelect value={s.quietStartHour} onChange={(v) => update({ quietStartHour: v })} />
            <em>到</em>
            <HourSelect value={s.quietEndHour} onChange={(v) => update({ quietEndHour: v })} />
          </span>
        </label>
      </section>

      <RelationshipAndAmbientStatus
        reminders={reminders}
        onRemoveReminder={onRemoveReminder}
      />

      {onExportVoidPack || onImportVoidPack ? (
        <VoidPackGiftSection
          locked={locked}
          onExport={onExportVoidPack}
          onImport={onImportVoidPack}
        />
      ) : null}

      {!locked ? <WorkshopAndLabSection /> : null}

      <section className="companion-settings__card companion-settings__row">
        <span>聊天记忆：{memoryCount} 条</span>
        {confirmClear ? (
          <span className="companion-settings__inline">
            <button
              type="button"
              className="companion-settings__danger"
              onClick={() => {
                onClearMemory();
                setConfirmClear(false);
              }}
            >
              确认清空
            </button>
            <button type="button" onClick={() => setConfirmClear(false)}>
              取消
            </button>
          </span>
        ) : (
          <button type="button" onClick={() => setConfirmClear(true)}>
            清空记忆
          </button>
        )}
      </section>

      <section className="companion-settings__card">
        <h4>她记得的事</h4>
        <small className="companion-settings__hint">
          这些是她从聊天里慢慢记住的关于你的事，只存在你本机、可随时删。敏感信息（密码、身份证、银行卡等）不会被记。
        </small>
        {facts.length === 0 ? (
          <p className="companion-settings__empty">还没有记住什么事 —— 多聊几句，她会记住你明确说过的话。</p>
        ) : (
          <ul className="companion-facts">
            {facts.map((f) => (
              <li key={f.id} className="companion-facts__item">
                <span className={`companion-facts__tag companion-facts__tag--${f.category}`}>
                  {CATEGORY_LABELS[f.category] ?? f.category}
                </span>
                <span className="companion-facts__text">{f.text}</span>
                <button
                  type="button"
                  className="companion-facts__del"
                  aria-label="删除这条记忆"
                  onClick={() => onDeleteFact(f.id)}
                >
                  删除
                </button>
              </li>
            ))}
          </ul>
        )}
        {facts.length > 0 ? (
          <div className="companion-settings__row">
            {confirmClearFacts ? (
              <span className="companion-settings__inline">
                <button
                  type="button"
                  className="companion-settings__danger"
                  onClick={() => {
                    onClearFacts();
                    setConfirmClearFacts(false);
                  }}
                >
                  确认全部清空
                </button>
                <button type="button" onClick={() => setConfirmClearFacts(false)}>
                  取消
                </button>
              </span>
            ) : (
              <button type="button" onClick={() => setConfirmClearFacts(true)}>
                全部清空
              </button>
            )}
          </div>
        ) : null}
      </section>

      <ComplianceSection
        showFirstUse={!firstUseSeen}
        onDismissFirstUse={() => {
          markFirstUseHintSeen();
          setFirstUseSeen(true);
        }}
        showLongSessionHint={showLongSessionHint}
        onAckLongSession={() => onAckLongSession?.()}
        onExit={onExit}
      />
    </div>
  );
}

/**
 * 合规区块：落实《人工智能拟人化互动服务管理暂行办法》（2026 年 7 月 15 日施行）
 * 的三项要求：首次使用提示 / 连续 2 小时提醒 / 退出入口。
 */
function ComplianceSection({
  showFirstUse,
  onDismissFirstUse,
  showLongSessionHint,
  onAckLongSession,
  onExit,
}: {
  showFirstUse: boolean;
  onDismissFirstUse: () => void;
  showLongSessionHint: boolean;
  onAckLongSession: () => void;
  onExit?: () => void;
}) {
  const [hideLong, setHideLong] = useState(false);
  return (
    <section className="companion-settings__card companion-compliance">
      <h4>关于这个虚拟形象</h4>
      <p className="companion-compliance__note">
        我是运行在本机上的虚拟形象，由《{REGULATION_NAME}》（{REGULATION_EFFECTIVE_DATE}施行）规范。
        我记住的关于你的事只存在你的设备里，你可以随时在上面逐条删除或一键清空。
      </p>

      {showFirstUse ? (
        <div className="companion-compliance__banner">
          <span>
            首次使用提示：我是 AI 虚拟形象，不是真人。我们聊过的内容和记住的事都只留在你本机，你随时可以删除或退出。
          </span>
          <button type="button" onClick={onDismissFirstUse}>
            知道了
          </button>
        </div>
      ) : null}

      {showLongSessionHint && !hideLong ? (
        <div className="companion-compliance__banner companion-compliance__banner--warn">
          <span>
            你已经连续陪我聊了挺久了，记得起来活动一下、休息眼睛～我是虚拟形象，不会累，但你的身体要紧。
          </span>
          <button type="button" onClick={() => { setHideLong(true); onAckLongSession(); }}>
            好的
          </button>
        </div>
      ) : null}

      {onExit ? (
        <div className="companion-settings__row">
          <button type="button" className="companion-settings__exit" onClick={() => onExit()}>
            退出
          </button>
        </div>
      ) : null}
    </section>
  );
}

function WorkshopAndLabSection() {
  const [status, setStatus] = useState<string | null>(null);
  const [theaterOn, setTheaterOn] = useState(() => multiAvatarTheater.getConfig().enabled);
  const [webcamOn, setWebcamOn] = useState(false);

  async function handleCardFile(file: File | undefined) {
    if (!file) return;
    setStatus(null);
    try {
      const lower = file.name.toLowerCase();
      const card = lower.endsWith(".png")
        ? extractCharaFromPng(new Uint8Array(await file.arrayBuffer()))
        : parseCharacterCardJson(JSON.parse(await file.text()));
      companionSettings.update({
        companionName: card.name,
        personaText: card.personaText,
      });
      setStatus(`已导入角色卡「${card.name}」`);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <section className="companion-settings__card">
      <h4>创意工坊 & 前沿实验室</h4>
      <div className="companion-settings__actions">
        <label className="companion-settings__file-btn">
          <input
            type="file"
            accept=".png,.json"
            onChange={(e) => {
              const f = e.currentTarget.files?.[0];
              e.currentTarget.value = "";
              void handleCardFile(f);
            }}
          />
          <span>导入酒馆角色卡 (.png/.json)</span>
        </label>
        {WORKSHOP_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            title={p.description}
            onClick={() => {
              companionSettings.update({
                ...(p.companionName ? { companionName: p.companionName } : {}),
                ...(p.personaText ? { personaText: p.personaText } : {}),
              });
              setStatus(`已切换人设模板：${p.title}`);
            }}
          >
            {p.title}
          </button>
        ))}
      </div>
      <label className="companion-settings__check">
        <input
          type="checkbox"
          checked={theaterOn}
          onChange={(e) => {
            const next = e.currentTarget.checked;
            setTheaterOn(next);
            multiAvatarTheater.setConfig({ enabled: next });
          }}
        />
        <span>桌面小剧场（开启副角色「小团子」同屏捧哏）</span>
      </label>
      <label className="companion-settings__check">
        <input
          type="checkbox"
          checked={webcamOn}
          onChange={(e) => {
            const next = e.currentTarget.checked;
            setWebcamOn(next);
            if (next) {
              const sensor = new WebcamEmotionSensor();
              void sensor.start().then((ok) => {
                if (!ok) {
                  setWebcamOn(false);
                  setStatus("无法访问摄像头，请检查权限");
                } else {
                  setStatus("摄像头本地情绪感知已开启（画面绝不上传）");
                  sensor.stop();
                }
              });
            }
          }}
        />
        <span>摄像头情绪感知（纯本地帧分析，绝不保存或上传画面）</span>
      </label>
      {status ? <small className="companion-settings__hint">{status}</small> : null}
    </section>
  );
}

function VoidPackGiftSection({
  locked,
  onExport,
  onImport,
}: {
  locked: boolean;
  onExport?: () => Promise<string>;
  onImport?: (file: File) => Promise<string>;
}) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function handleExport() {
    if (!onExport) return;
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      setMsg(await onExport());
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleImport(file: File | undefined) {
    if (!file || !onImport) return;
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      setMsg(await onImport(file));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="companion-settings__card">
      <h4>专属陪伴礼物包 (.voidpack)</h4>
      <small className="companion-settings__hint">
        把调好的形象、声音、人设与加密后的 Key 一键打包成单个 <code>.voidpack</code> 文件，不用重新编译即可送人；也可以直接把 <code>.voidpack</code> 拖进小人窗口导入。
      </small>
      <div className="companion-settings__actions">
        {!locked && onExport ? (
          <button type="button" disabled={busy} onClick={() => void handleExport()}>
            {busy ? "正在打包…" : "导出加密礼物包"}
          </button>
        ) : null}
        {onImport ? (
          <label className="companion-settings__file-btn">
            <input
              type="file"
              accept=".voidpack,application/octet-stream"
              disabled={busy}
              onChange={(e) => {
                const f = e.currentTarget.files?.[0];
                e.currentTarget.value = "";
                void handleImport(f);
              }}
            />
            <span>{busy ? "处理中…" : "导入 .voidpack"}</span>
          </label>
        ) : null}
        {msg ? <em>{msg}</em> : null}
        {err ? <em className="companion-settings__error">{err}</em> : null}
      </div>
    </section>
  );
}

function RelationshipAndAmbientStatus({
  reminders = [],
  onRemoveReminder,
}: {
  reminders?: readonly ScheduledReminder[];
  onRemoveReminder?: (id: string) => void;
}) {
  const rel = getLatestRelationshipState();
  const tier = deriveRelationshipTier(rel);
  const ctx = desktopContextMonitor.getSnapshot();
  const days = rel?.activeDays ?? 0;
  const interactions = rel?.interactionCount ?? 0;
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    <section className="companion-settings__card">
      <h4>关系与在场感知</h4>
      <small className="companion-settings__hint">
        当前关系阶段：<strong>{tier.label}</strong>
        {days > 0 ? ` · 已相伴 ${days} 天` : ""}
        {interactions > 0 ? ` · 互动 ${interactions} 次` : ""}
      </small>
      {ctx?.activity || ctx?.music?.playing ? (
        <small className="companion-settings__hint">
          当前感知：
          {ctx.activity ? `正在${ctx.activity.label}` : ""}
          {ctx.activity && ctx.music?.playing ? " · " : ""}
          {ctx.music?.playing ? `正在听《${ctx.music.track}》` : ""}
        </small>
      ) : null}
      {reminders.length > 0 ? (
        <ul className="companion-facts">
          {reminders.map((r) => {
            const d = new Date(r.triggerAt);
            return (
              <li key={r.id} className="companion-facts__item">
                <span className="companion-facts__tag companion-facts__tag--schedule">
                  ⏰ {pad(d.getHours())}:{pad(d.getMinutes())}
                </span>
                <span className="companion-facts__text">{r.taskText}</span>
                {onRemoveReminder ? (
                  <button
                    type="button"
                    className="companion-facts__del"
                    aria-label="取消这条提醒"
                    onClick={() => onRemoveReminder(r.id)}
                  >
                    ×
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <small className="companion-settings__hint">
          小贴士：直接对她说「20分钟后提醒我休息」或「下午3点提醒我开会」即可定闹钟。
        </small>
      )}
    </section>
  );
}

function HourSelect({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(Number(e.currentTarget.value))}>
      {Array.from({ length: 24 }, (_, h) => (
        <option key={h} value={h}>
          {String(h).padStart(2, "0")}:00
        </option>
      ))}
    </select>
  );
}

/**
 * 声音：系统语音 / 你的克隆声音（硅基流动 CosyVoice2，OpenAI 兼容 /audio/speech）。
 * 在这里上传 8–10 秒你的录音 + 逐字文本即可完成克隆，音色 uri 自动填入。
 */
/** 硅基流动声音复刻接受的格式：mp3 / wav / pcm / opus（m4a、aac 会被拒绝） */
export function isSupportedVoiceFile(name: string): boolean {
  return /\.(mp3|wav|opus|pcm)$/i.test(name.trim());
}

function VoiceSection({ onPreviewVoice }: { onPreviewVoice?: (text: string) => Promise<void> }) {
  const s = useCompanionSettings();
  const update = companionSettings.update.bind(companionSettings);
  const [showKey, setShowKey] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [transcript, setTranscript] = useState("");
  const [busy, setBusy] = useState<"upload" | "preview" | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  async function upload() {
    if (!file) {
      setMsg("⚠️ 先选择一段录音文件");
      return;
    }
    if (!isSupportedVoiceFile(file.name)) {
      setMsg("⚠️ 只支持 mp3 / wav / opus。手机录的 m4a 请先转成 mp3（见落地指南）");
      return;
    }
    setBusy("upload");
    setMsg(null);
    try {
      const uri = await uploadVoiceSample({
        baseUrl: s.voiceBaseUrl,
        apiKey: s.voiceApiKey,
        model: s.voiceModel,
        name: "companion-voice",
        transcript,
        file,
        fileName: file.name,
        fetchImpl: localFetch,
      });
      update({ voiceId: uri, voiceMode: "clone" });
      setMsg("✅ 声音克隆好了，点「试听」听听像不像");
    } catch (e) {
      setMsg(`⚠️ ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(null);
    }
  }

  async function preview() {
    if (!onPreviewVoice) return;
    setBusy("preview");
    setMsg(null);
    try {
      const who = s.userNickname.trim();
      await onPreviewVoice(`${who ? who + "，" : ""}今天过得怎么样？记得早点休息哦。`);
      setMsg("✅ 正在播放");
    } catch (e) {
      setMsg(`⚠️ ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="companion-settings__card">
      <h4>声音</h4>
      <label className="companion-settings__field">
        <span>朗读</span>
        <select value={s.voiceMode} onChange={(e) => update({ voiceMode: e.currentTarget.value as VoiceMode })}>
          <option value="system">系统语音</option>
          <option value="clone">我的声音（云端克隆）</option>
        </select>
      </label>

      {s.voiceMode === "clone" ? (
        <>
          <label className="companion-settings__field">
            <span>API Key</span>
            <span className="companion-settings__inline">
              <input
                type={showKey ? "text" : "password"}
                value={s.voiceApiKey}
                placeholder="硅基流动 sk-..."
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => update({ voiceApiKey: e.currentTarget.value.trim() })}
              />
              <button type="button" onClick={() => setShowKey((v) => !v)}>
                {showKey ? "隐藏" : "显示"}
              </button>
            </span>
          </label>
          <small className="companion-settings__hint">Key 在 {VOICE_DEFAULTS.keyUrl} 申请（和聊天模型的 Key 不是同一个）</small>

          <label className="companion-settings__field companion-settings__field--block">
            <span>
              录音样本 <small>（8–10 秒，只有你一个人说话，安静环境）</small>
            </span>
            <input
              type="file"
              accept=".mp3,.wav,.opus,audio/mpeg,audio/wav,audio/x-wav,audio/opus"
              onChange={(e) => setFile(e.currentTarget.files?.[0] ?? null)}
            />
          </label>
          <label className="companion-settings__field companion-settings__field--block">
            <span>录音里说的话 <small>（逐字一致）</small></span>
            <textarea
              rows={2}
              value={transcript}
              placeholder="例：今天天气真好，我们晚上一起去吃火锅吧，我已经想了一整天了。"
              onChange={(e) => setTranscript(e.currentTarget.value)}
            />
          </label>
          <div className="companion-settings__row">
            <button type="button" disabled={busy !== null} onClick={() => void upload()}>
              {busy === "upload" ? "上传中…" : "上传并克隆"}
            </button>
            <button type="button" disabled={busy !== null || !s.voiceId} onClick={() => void preview()}>
              {busy === "preview" ? "合成中…" : "试听"}
            </button>
          </div>
          {msg ? <small className="companion-settings__hint">{msg}</small> : null}

          <label className="companion-settings__field">
            <span>音色</span>
            <input
              value={s.voiceId}
              placeholder="上传后自动填入 speech:..."
              spellCheck={false}
              onChange={(e) => update({ voiceId: e.currentTarget.value.trim() })}
            />
          </label>
          <label className="companion-settings__field">
            <span>模型</span>
            <input value={s.voiceModel} spellCheck={false} onChange={(e) => update({ voiceModel: e.currentTarget.value })} />
          </label>
          <label className="companion-settings__field">
            <span>接口地址</span>
            <input value={s.voiceBaseUrl} spellCheck={false} onChange={(e) => update({ voiceBaseUrl: e.currentTarget.value })} />
          </label>
          <small className="companion-settings__hint">合成失败会自动改用系统语音，不会没声音。</small>
        </>
      ) : null}
    </section>
  );
}

const LEVEL_MARK: Record<string, string> = { ok: "✓", auto: "✓", missing: "✗" };

/**
 * 形象：选一个 .vrm 文件就换上（先体检，能用才换）；体检单用大白话告诉你眨眼 / 口型 / 表情 / 骨骼能不能用。
 */
function ModelSection({ meta, health, notice, onImport, onReset }: ModelSectionProps) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setMsg("正在检查模型…");
    try {
      await onImport(file);
      setMsg("✅ 已换上新形象");
    } catch (e) {
      setMsg(`⚠️ ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="companion-settings__card">
      <h4>形象</h4>
      <div className="companion-settings__row">
        <span>
          现在：{meta ? meta.fileName : "默认形象"}
          {meta ? <small>（{(meta.bytes / 1024 / 1024).toFixed(1)} MB）</small> : null}
        </span>
      </div>

      {health ? (
        <ul className="companion-model-health">
          {health.items.map((item) => (
            <li key={item.label} className={`companion-model-health__${item.level}`}>
              <b>{LEVEL_MARK[item.level]}</b> {item.label}：{item.detail}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="companion-settings__row">
        <label className={"companion-settings__filebtn" + (busy ? " is-busy" : "")}>
          {busy ? "检查中…" : "更换形象（选择 .vrm）"}
          <input
            type="file"
            accept=".vrm,.glb"
            disabled={busy}
            onChange={(e) => {
              const f = e.currentTarget.files?.[0];
              e.currentTarget.value = "";
              void pick(f);
            }}
          />
        </label>
        <button type="button" disabled={busy} onClick={() => window.__avatarOSAgent?.tryLook()}>
          试一下
        </button>
        {meta ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setMsg(null);
              void onReset();
            }}
          >
            恢复默认形象
          </button>
        ) : null}
      </div>
      {meta ? (
        <small className="companion-settings__hint">
          💡 已切换自定义形象，若声音与形象性别不符，可在上方「声音」设置中切换女声/男声或使用 8 秒声音克隆。
        </small>
      ) : null}
      {notice ? <small className="companion-settings__hint">⚠️ {notice}</small> : null}
      {msg ? <small className="companion-settings__hint">{msg}</small> : null}
      <small className="companion-settings__hint">
        没有模型？写实风格：用一张正脸自拍在 vtubeme.com 生成 VRM；卡通风格：用免费的 VRoid Studio 捏一个导出 VRM。
      </small>
      <div style={{ marginTop: 12 }}>
        <small className="companion-settings__hint">
          {t("settings.language", "zh-CN")}: {getSupportedLocales().join(" / ")}
        </small>
      </div>
      <div style={{ marginTop: 8 }}>
        {(() => {
          const rel = getLatestRelationshipState();
          const tier = deriveRelationshipTier(rel);
          return (
            <CompanionDashboard
              stageName={tier.label}
              companionDays={1}
              familiarity={rel?.familiarity ?? 0.1}
              trust={rel?.familiarity ?? 0.1}
              attachment={rel?.attachment ?? 0.05}
              memoryCategories={{}}
            />
          );
        })()}
      </div>
    </section>
  );
}
