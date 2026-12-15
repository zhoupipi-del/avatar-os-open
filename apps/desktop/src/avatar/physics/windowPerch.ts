export interface WindowRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PerchTarget {
  x: number;
  y: number;
  mode: "window-top" | "taskbar-floor";
}

/**
 * Computes a safe perch coordinate on top of the active foreground window,
 * falling back to the work-area floor if the window is too small or off-screen.
 */
export function computeWindowPerchTarget(
  win: WindowRect | null,
  workArea: WindowRect,
  avatarWidth = 220,
  avatarHeight = 280,
): PerchTarget {
  if (!win || win.width < avatarWidth * 0.8 || win.y - avatarHeight * 0.6 < workArea.y) {
    return {
      x: Math.round(workArea.x + (workArea.width - avatarWidth) * 0.85),
      y: Math.round(workArea.y + workArea.height - avatarHeight),
      mode: "taskbar-floor",
    };
  }

  const minX = workArea.x;
  const maxX = workArea.x + workArea.width - avatarWidth;
  const rawX = win.x + win.width * 0.72 - avatarWidth * 0.5;
  const clampedX = Math.max(minX, Math.min(maxX, rawX));
  const perchY = Math.max(workArea.y, win.y - avatarHeight * 0.78);

  return {
    x: Math.round(clampedX),
    y: Math.round(perchY),
    mode: "window-top",
  };
}
