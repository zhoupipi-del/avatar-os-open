/**
 * realtime-voice —— 实时全双工语音通话客户端（OpenAI Realtime API / WebSocket 协议）
 *
 * 跳过传统 "录音 -> ASR -> LLM -> TTS" 接力延迟，通过 WebSocket 直接收发实时音频流与字幕增量，
 * 并在检测到用户开口（input_audio_buffer.speech_started）时自动触发打断（barge-in）。
 */

export type RealtimeSessionState = "disconnected" | "connecting" | "connected" | "error";

export interface RealtimeSocketLike {
  readonly readyState: number;
  onopen: (() => void) | null;
  onmessage: ((ev: { data: string }) => void) | null;
  onerror: (() => void) | null;
  onclose: (() => void) | null;
  send(data: string): void;
  close(): void;
}

export interface RealtimeVoiceOptions {
  readonly wsUrl: string;
  readonly apiKey?: string;
  readonly instructions?: string;
  readonly createSocket?: (url: string) => RealtimeSocketLike;
  readonly onStateChange?: (state: RealtimeSessionState) => void;
  readonly onTranscriptDelta?: (delta: string) => void;
  readonly onAudioDelta?: (base64Pcm16: string) => void;
  readonly onUserSpeechStarted?: () => void;
  readonly onError?: (message: string) => void;
}

export class RealtimeVoiceSession {
  private state: RealtimeSessionState = "disconnected";
  private ws: RealtimeSocketLike | null = null;

  constructor(private readonly opts: RealtimeVoiceOptions) {}

  getState(): RealtimeSessionState {
    return this.state;
  }

  connect(): void {
    if (this.state === "connecting" || this.state === "connected") return;
    const url = this.opts.wsUrl.trim();
    if (!url) {
      this.setState("error");
      this.opts.onError?.("未配置 Realtime WebSocket 地址");
      return;
    }

    this.setState("connecting");
    const factory =
      this.opts.createSocket ??
      ((u: string) => new WebSocket(u) as unknown as RealtimeSocketLike);

    let ws: RealtimeSocketLike;
    try {
      ws = factory(url);
    } catch (err) {
      this.setState("error");
      this.opts.onError?.(err instanceof Error ? err.message : String(err));
      return;
    }

    this.ws = ws;
    ws.onopen = () => {
      this.setState("connected");
      ws.send(
        JSON.stringify({
          type: "session.update",
          session: {
            modalities: ["audio", "text"],
            instructions: this.opts.instructions ?? "你是一个温暖自然的桌面数字生命伙伴。",
            input_audio_format: "pcm16",
            output_audio_format: "pcm16",
            turn_detection: { type: "server_vad" },
          },
        }),
      );
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data) as {
          type?: string;
          delta?: string;
          error?: { message?: string };
        };
        switch (msg.type) {
          case "input_audio_buffer.speech_started":
            this.opts.onUserSpeechStarted?.();
            break;
          case "response.audio_transcript.delta":
            if (typeof msg.delta === "string") {
              this.opts.onTranscriptDelta?.(msg.delta);
            }
            break;
          case "response.audio.delta":
            if (typeof msg.delta === "string") {
              this.opts.onAudioDelta?.(msg.delta);
            }
            break;
          case "error":
            this.opts.onError?.(msg.error?.message ?? "Realtime 会话错误");
            break;
        }
      } catch {
        // 忽略非 JSON 帧
      }
    };

    ws.onerror = () => {
      this.setState("error");
      this.opts.onError?.("Realtime WebSocket 连接异常");
    };

    ws.onclose = () => {
      this.ws = null;
      if (this.state !== "error") {
        this.setState("disconnected");
      }
    };
  }

  sendAudioChunk(base64Pcm16: string): void {
    if (this.state !== "connected" || !this.ws) return;
    this.ws.send(
      JSON.stringify({
        type: "input_audio_buffer.append",
        audio: base64Pcm16,
      }),
    );
  }

  sendTextMessage(text: string): void {
    const clean = text.trim();
    if (this.state !== "connected" || !this.ws || !clean) return;
    this.ws.send(
      JSON.stringify({
        type: "conversation.item.create",
        item: {
          type: "message",
          role: "user",
          content: [{ type: "input_text", text: clean }],
        },
      }),
    );
    this.ws.send(JSON.stringify({ type: "response.create" }));
  }

  disconnect(): void {
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.setState("disconnected");
  }

  private setState(next: RealtimeSessionState): void {
    this.state = next;
    this.opts.onStateChange?.(next);
  }
}
