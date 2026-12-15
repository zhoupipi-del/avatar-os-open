/**
 * useVoidCompanionExtras —— 从 VoidVrmSkin 抽离的语音输入、多模态识图、.voidpack 礼物包与拖拽交互 Hook（优先级 2 / 3 / 4）
 *
 * 保持 VoidVrmSkin 主组件职责清晰，将「麦克风输入」「图片粘贴/拖拽/预览」「.voidpack 加密礼物包导入导出」独立封装。
 */

import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import { companionSettings } from "../../companion/companion-settings";
import { markUserActivity } from "../../companion/activity";
import { localFetch } from "../../platform/local-fetch";
import { CompanionSpeechInput, type SpeechInputState } from "../../companion/speech-input";
import { readImageFileAsAttachment, type VisionAttachment } from "../../companion/vision-companion";
import { captureScreenAsAttachment } from "../../companion/screen-capture";
import { reminderScheduler, type ScheduledReminder } from "../../companion/reminder-scheduler";
import {
  VadWakeListener,
  isHandsFreeVadEnabled,
  setHandsFreeVadEnabled,
} from "../../companion/vad-listener";
import { exportVoidPack, importVoidPack } from "../../companion/voidpack";
import {
  loadCustomAvatar,
  readCustomAvatarMeta,
  saveCustomAvatar,
  type CustomAvatarMeta,
} from "../custom-avatar-store";
import type { ModelHealth } from "../model-health";

export interface UseVoidCompanionExtrasOptions {
  readonly displayName: string;
  readonly onImportVrmFile: (file: File) => Promise<ModelHealth>;
  readonly onApplyCustomVrmBytes: (bytes: Uint8Array | null, meta: CustomAvatarMeta | null) => void;
  readonly onOpenDock: () => void;
  /** 当前智能体是否正在思考或播音（用于免按键 VAD 抑制自激回声） */
  readonly isAvatarBusy?: () => boolean;
}

export function useVoidCompanionExtras({
  displayName,
  onImportVrmFile,
  onApplyCustomVrmBytes,
  onOpenDock,
  isAvatarBusy,
}: UseVoidCompanionExtrasOptions) {
  const [voiceInputState, setVoiceInputState] = useState<SpeechInputState>("idle");
  const [interimVoiceText, setInterimVoiceText] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [visionAttachment, setVisionAttachment] = useState<VisionAttachment | null>(null);
  const [draggingOver, setDraggingOver] = useState(false);
  const [handsFreeVad, setHandsFreeVad] = useState<boolean>(() => isHandsFreeVadEnabled());
  const [reminders, setReminders] = useState<readonly ScheduledReminder[]>(() => reminderScheduler.list());

  useEffect(() => {
    setReminders(reminderScheduler.list());
    return reminderScheduler.subscribe((list) => setReminders(list));
  }, []);

  const speechInputRef = useRef<CompanionSpeechInput | null>(null);
  useEffect(() => {
    const ctrl = new CompanionSpeechInput({
      getSettings: () => companionSettings.get(),
      onInterrupt: () => {
        markUserActivity();
        window.__avatarOSAgent?.interrupt();
      },
      fetchImpl: localFetch,
    });
    speechInputRef.current = ctrl;
    return () => {
      ctrl.cancel();
      speechInputRef.current = null;
    };
  }, []);

  const toggleVoiceInput = useCallback(() => {
    setNotice(null);
    setInterimVoiceText("");
    void speechInputRef.current?.toggle({
      onStateChange: setVoiceInputState,
      onInterim: (t) => setInterimVoiceText(t),
      onFinal: (t) => {
        setInterimVoiceText("");
        markUserActivity();
        void window.__avatarOSAgent?.receiveText(t);
      },
      onError: (msg) => setNotice(msg),
    });
  }, []);

  const attachImageFile = useCallback(
    async (file: File) => {
      setNotice(null);
      try {
        const att = await readImageFileAsAttachment(file);
        setVisionAttachment(att);
        onOpenDock();
      } catch (err) {
        setNotice(err instanceof Error ? err.message : String(err));
      }
    },
    [onOpenDock],
  );

  const clearVisionAttachment = useCallback(() => {
    setVisionAttachment(null);
  }, []);

  const captureScreen = useCallback(async () => {
    setNotice(null);
    try {
      const att = await captureScreenAsAttachment();
      setVisionAttachment(att);
      onOpenDock();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    }
  }, [onOpenDock]);

  const toggleHandsFreeVad = useCallback((enabled: boolean) => {
    setHandsFreeVadEnabled(enabled);
    setHandsFreeVad(enabled);
  }, []);

  useEffect(() => {
    if (!handsFreeVad) return;
    const listener = new VadWakeListener({
      isSuppressed: () => Boolean(isAvatarBusy?.()),
      onSpeechStart: () => {
        if (speechInputRef.current?.getState() === "idle") {
          onOpenDock();
          void speechInputRef.current.start({
            onStateChange: setVoiceInputState,
            onInterim: (t) => setInterimVoiceText(t),
            onFinal: (t) => {
              setInterimVoiceText("");
              markUserActivity();
              void window.__avatarOSAgent?.receiveText(t);
            },
            onError: (msg) => setNotice(msg),
          });
        }
      },
      onSpeechEnd: () => {
        if (speechInputRef.current?.getState() === "listening") {
          void speechInputRef.current.stop();
        }
      },
    });
    void listener.start();
    return () => {
      listener.stop();
    };
  }, [handsFreeVad, isAvatarBusy, onOpenDock]);

  const exportGiftPack = useCallback(async (): Promise<string> => {
    const s = companionSettings.get();
    const vrmBytes = await loadCustomAvatar();
    const meta = readCustomAvatarMeta();
    const packBytes = await exportVoidPack({
      settings: s,
      lockOnImport: true,
      vrmBytes,
      vrmFileName: meta?.fileName ?? null,
    });
    const safeName = (displayName.replace(/[^A-Za-z0-9_\u4e00-\u9fa5-]+/g, "") || "VOID").slice(0, 24);
    const fileName = `${safeName}.voidpack`;
    const blob = new Blob([packBytes as BlobPart], { type: "application/octet-stream" });
    const url = URL.createObjectURL(blob);
    try {
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } finally {
      window.setTimeout(() => URL.revokeObjectURL(url), 2000);
    }
    return `已导出加密礼物包 ${fileName}（发给对方后拖入窗口即可使用）`;
  }, [displayName]);

  const importGiftPackFile = useCallback(
    async (file: File): Promise<string> => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const imported = await importVoidPack(bytes);
      if (imported.vrmBytes && imported.vrmBytes.byteLength > 0) {
        await saveCustomAvatar(imported.vrmBytes, imported.manifest.vrmFileName || "gift.vrm");
        onApplyCustomVrmBytes(imported.vrmBytes, readCustomAvatarMeta());
      }
      companionSettings.applyGiftSettings(imported.manifest.settings, imported.manifest.lockOnImport);
      const who = imported.manifest.settings.companionName?.trim() || "陪伴包";
      return `已成功导入「${who}」的专属陪伴包`;
    },
    [onApplyCustomVrmBytes],
  );

  const onStageDragOver = useCallback((e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDraggingOver(true);
  }, []);

  const onStageDragLeave = useCallback((e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDraggingOver(false);
  }, []);

  const onStageDrop = useCallback(
    (e: DragEvent<HTMLElement>) => {
      e.preventDefault();
      e.stopPropagation();
      setDraggingOver(false);
      const file = e.dataTransfer?.files?.[0];
      if (!file) return;
      const lower = file.name.toLowerCase();
      if (lower.endsWith(".voidpack")) {
        void importGiftPackFile(file)
          .then((msg) => setNotice(msg))
          .catch((err) => setNotice(err instanceof Error ? err.message : String(err)));
        return;
      }
      if (lower.endsWith(".vrm") || lower.endsWith(".glb") || lower.endsWith(".splat")) {
        void onImportVrmFile(file)
          .then(() => setNotice(`已换上新形象 ${file.name}`))
          .catch((err) => setNotice(err instanceof Error ? err.message : String(err)));
        return;
      }
      void attachImageFile(file);
    },
    [attachImageFile, importGiftPackFile, onImportVrmFile],
  );

  return {
    voiceInputState,
    interimVoiceText,
    notice,
    setNotice,
    visionAttachment,
    attachImageFile,
    clearVisionAttachment,
    captureScreen,
    handsFreeVad,
    toggleHandsFreeVad,
    reminders,
    removeReminder: (id: string) => reminderScheduler.remove(id),
    exportGiftPack,
    importGiftPackFile,
    draggingOver,
    onStageDragOver,
    onStageDragLeave,
    onStageDrop,
    toggleVoiceInput,
  };
}
