export type Locale = "zh-CN" | "en-US";

const MESSAGES: Record<Locale, Record<string, string>> = {
  "zh-CN": {
    "app.title": "AvatarOS 桌面数字生命",
    "tray.showHide": "显示 / 隐藏",
    "tray.alwaysOnTop": "总在最前",
    "tray.autoStart": "开机自动启动",
    "tray.quit": "退出",
    "settings.title": "设置中心",
    "settings.language": "界面语言",
    "chat.placeholder": "和她说点什么…（Enter 发送，Esc 打断）",
  },
  "en-US": {
    "app.title": "AvatarOS Desktop Companion",
    "tray.showHide": "Show / Hide",
    "tray.alwaysOnTop": "Always on Top",
    "tray.autoStart": "Launch at Login",
    "tray.quit": "Quit",
    "settings.title": "Settings",
    "settings.language": "Language",
    "chat.placeholder": "Say something... (Enter to send, Esc to interrupt)",
  },
};

export function t(key: string, locale: Locale = "zh-CN"): string {
  return MESSAGES[locale]?.[key] ?? MESSAGES["zh-CN"][key] ?? key;
}

export function getSupportedLocales(): Locale[] {
  return ["zh-CN", "en-US"];
}
