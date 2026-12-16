import type { VoidMotionType } from "../void-calibration";

export interface TapReaction {
  motion: VoidMotionType;
  bubbleText: string;
}

const TAP_REACTIONS: TapReaction[] = [
  { motion: "GREET", bubbleText: "嗨~ 我在呢！" },
  { motion: "BOUNCE_HAPPY", bubbleText: "嘿嘿，点我干嘛~" },
  { motion: "PEEK", bubbleText: "在看我吗？" },
  { motion: "HAPPY_IDLE", bubbleText: "今天也要加油呀！" },
];

export function pickTapReaction(tapCount: number): TapReaction {
  const idx = Math.abs(Math.floor(tapCount)) % TAP_REACTIONS.length;
  return TAP_REACTIONS[idx];
}

export function pickIdleLivelyMotion(tick: number): VoidMotionType {
  const pool: VoidMotionType[] = ["HAPPY_IDLE", "PEEK", "GREET_ALT", "BOUNCE_HAPPY"];
  return pool[Math.abs(Math.floor(tick)) % pool.length];
}
