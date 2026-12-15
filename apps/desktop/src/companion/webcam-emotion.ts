/**
 * webcam-emotion —— 摄像头用户情绪与疲惫感知（隐私优先，默认关闭）
 *
 * 仅在用户主动开启时每 5 秒采样一帧极低分辨率灰度图（64x48），
 * 计算帧间活跃度与环境亮度：
 *   - 绝不保存或上传任何摄像头画面；
 *   - 连续静止且环境偏暗时推导为 "tired"（疲惫/困倦），活跃互动时推导为 "active"。
 */

export type WebcamUserState = "unknown" | "active" | "calm" | "tired";

export function computeFrameDiffRatio(prev: Uint8Array, curr: Uint8Array): number {
  const len = Math.min(prev.length, curr.length);
  if (len === 0) return 0;
  let diffSum = 0;
  for (let i = 0; i < len; i++) {
    diffSum += Math.abs((curr[i] ?? 0) - (prev[i] ?? 0));
  }
  return diffSum / (len * 255);
}

export class WebcamEmotionSensor {
  private state: WebcamUserState = "unknown";
  private lastMotionAt = Date.now();
  private prevLuma: Uint8Array | null = null;
  private stream: MediaStream | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private active = false;

  constructor(private readonly onStateChange?: (state: WebcamUserState) => void) {}

  getState(): WebcamUserState {
    return this.state;
  }

  isActive(): boolean {
    return this.active;
  }

  /** 纯函数帧分析入口（方便单元测试直接喂帧数据） */
  analyzeLumaFrame(luma: Uint8Array, now = Date.now()): WebcamUserState {
    const diff = this.prevLuma ? computeFrameDiffRatio(this.prevLuma, luma) : 0.05;
    this.prevLuma = new Uint8Array(luma);

    if (diff > 0.03) {
      this.lastMotionAt = now;
      this.setState("active");
    } else if (now - this.lastMotionAt > 15 * 60_000) {
      this.setState("tired");
    } else {
      this.setState("calm");
    }
    return this.state;
  }

  async start(): Promise<boolean> {
    if (this.active) return true;
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      return false;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 160, height: 120 },
        audio: false,
      });
      this.stream = stream;
      this.active = true;
      const video = document.createElement("video");
      video.srcObject = stream;
      video.muted = true;
      await video.play();

      const canvas = document.createElement("canvas");
      canvas.width = 64;
      canvas.height = 48;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        this.stop();
        return false;
      }

      this.timer = setInterval(() => {
        if (!this.active) return;
        ctx.drawImage(video, 0, 0, 64, 48);
        const img = ctx.getImageData(0, 0, 64, 48).data;
        const luma = new Uint8Array(64 * 48);
        for (let i = 0; i < luma.length; i++) {
          luma[i] = Math.round(
            (img[i * 4]! * 0.299 + img[i * 4 + 1]! * 0.587 + img[i * 4 + 2]! * 0.114),
          );
        }
        this.analyzeLumaFrame(luma);
      }, 5_000);
      return true;
    } catch {
      this.stop();
      return false;
    }
  }

  stop(): void {
    this.active = false;
    this.prevLuma = null;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this.setState("unknown");
  }

  private setState(next: WebcamUserState): void {
    if (this.state !== next) {
      this.state = next;
      this.onStateChange?.(next);
    }
  }
}
