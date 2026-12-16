/**
 * mcp-bridge —— 桌面端 MCP 工具箱装配（内置安全工具 + 外部 MCP Server 连接）
 */

import { McpHttpTransport, McpToolManager } from "@avatar-os/mcp-client";
import { memoryStore } from "@avatar-os/memory";
import { localFetch } from "../platform/local-fetch";
import { reminderScheduler } from "./reminder-scheduler";
import { desktopContextMonitor } from "./desktop-context";

export function createDesktopMcpManager(): McpToolManager {
  const manager = new McpToolManager();

  manager.registerLocalTool(
    {
      name: "get_current_time",
      description: "获取当前的准确日期、星期与时间",
      inputSchema: { type: "object", properties: {} },
    },
    () => {
      const now = new Date();
      return JSON.stringify({
        iso: now.toISOString(),
        local: now.toLocaleString("zh-CN"),
      });
    },
  );

  manager.registerLocalTool(
    {
      name: "create_reminder",
      description: "为用户创建一个定时提醒/小闹钟",
      inputSchema: {
        type: "object",
        properties: {
          delayMinutes: { type: "number", description: "多少分钟后提醒" },
          text: { type: "string", description: "提醒内容" },
        },
        required: ["delayMinutes", "text"],
      },
    },
    (args) => {
      const mins = Number(args.delayMinutes);
      const text = String(args.text ?? "").trim();
      if (!Number.isFinite(mins) || mins <= 0 || !text) {
        return "参数无效：需要正数 delayMinutes 和非空 text";
      }
      const rem = reminderScheduler.schedule(text, Math.round(mins * 60_000));
      return `已设置提醒「${rem.taskText}」，将在 ${mins} 分钟后响铃`;
    },
  );

  manager.registerLocalTool(
    {
      name: "list_reminders",
      description: "查看当前所有待触发的定时提醒/闹钟",
      inputSchema: { type: "object", properties: {} },
    },
    () => {
      const list = reminderScheduler.list();
      if (list.length === 0) return "当前没有待触发的提醒";
      return JSON.stringify(
        list.map((r) => ({
          text: r.taskText,
          triggerAt: new Date(r.triggerAt).toLocaleTimeString("zh-CN"),
        })),
      );
    },
  );

  manager.registerLocalTool(
    {
      name: "search_memory_facts",
      description: "检索关于用户的长期记忆事实（喜好、习惯、关系、约定等）",
      inputSchema: {
        type: "object",
        properties: {
          keyword: { type: "string", description: "可选过滤关键词" },
        },
      },
    },
    async (args) => {
      const kw = String(args.keyword ?? "").trim().toLowerCase();
      const facts = await memoryStore.listActiveFacts();
      const filtered = kw
        ? facts.filter((f) => f.text.toLowerCase().includes(kw) || f.category.toLowerCase().includes(kw))
        : facts.slice(0, 12);
      if (filtered.length === 0) return "没有找到相关长期记忆";
      return JSON.stringify(filtered.map((f) => ({ category: f.category, text: f.text })));
    },
  );

  manager.registerLocalTool(
    {
      name: "get_desktop_activity",
      description: "获取用户当前正在进行的桌面活动类别与背景音乐",
      inputSchema: { type: "object", properties: {} },
    },
    () => {
      const snap = desktopContextMonitor.getSnapshot();
      if (!snap) return "暂无桌面活动感知";
      return JSON.stringify({
        activity: snap.activity?.label ?? null,
        continuousMinutes: snap.continuousMinutes,
        music: snap.music?.playing ? `${snap.music.track} (${snap.music.player})` : null,
      });
    },
  );

  manager.registerLocalTool(
    {
      name: "clipboard_read",
      description: "读取用户剪贴板里的纯文本内容（用于帮忙总结、翻译或查错）",
      inputSchema: { type: "object", properties: {} },
    },
    async () => {
      if (typeof navigator === "undefined" || !navigator.clipboard?.readText) {
        return "当前环境不支持读取剪贴板";
      }
      const text = (await navigator.clipboard.readText()).trim();
      return text ? text.slice(0, 1500) : "剪贴板为空";
    },
  );

  manager.registerLocalTool(
    {
      name: "clipboard_write",
      description: "把整理好的文本写入用户剪贴板，方便对方直接粘贴",
      inputSchema: {
        type: "object",
        properties: { text: { type: "string", description: "要写入剪贴板的文本" } },
        required: ["text"],
      },
    },
    async (args) => {
      const text = String(args.text ?? "");
      if (!text.trim()) return "写入内容不能为空";
      if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
        return "当前环境不支持写入剪贴板";
      }
      await navigator.clipboard.writeText(text);
      return "已复制到剪贴板";
    },
  );

  manager.registerLocalTool(
    {
      name: "open_url_safe",
      description: "在默认浏览器中安全打开一个 http/https 网页链接",
      inputSchema: {
        type: "object",
        properties: { url: { type: "string", description: "必须是 http:// 或 https:// 开头的链接" } },
        required: ["url"],
      },
    },
    (args) => {
      const raw = String(args.url ?? "").trim();
      if (!/^https?:\/\//i.test(raw)) {
        return "安全拦截：只允许打开 http:// 或 https:// 协议的网页";
      }
      if (typeof window !== "undefined" && typeof window.open === "function") {
        window.open(raw, "_blank", "noopener,noreferrer");
        return `已为你打开链接：${raw}`;
      }
      return `链接已校验通过：${raw}`;
    },
  );

  return manager;
}

export const desktopMcpManager = createDesktopMcpManager();

export async function connectExternalMcpServer(endpoint: string): Promise<string[]> {
  const clean = endpoint.trim();
  if (!clean) throw new Error("请输入 MCP Server 地址");
  const transport = new McpHttpTransport({
    id: clean,
    endpoint: clean,
    fetchImpl: localFetch,
  });
  const tools = await desktopMcpManager.connectServer(transport);
  return tools.map((t) => t.name);
}

/**
 * 轻量自然语言快捷工具路由：无需等待大模型多轮 Tool Calling，
 * 直接把高频桌面指令（查时间、看提醒）路由到本地 MCP 工具执行。
 */
export async function tryExecuteQuickDesktopCommand(
  text: string,
  manager: McpToolManager,
): Promise<string | null> {
  const trimmed = text.trim();
  if (/^(现在几点|几点了|当前时间|今天几号)/.test(trimmed)) {
    const res = await manager.callTool("get_current_time", {});
    return typeof res === "string" ? res : JSON.stringify(res);
  }
  if (/^(查看提醒|有哪些提醒|我的闹钟)/.test(trimmed)) {
    const res = await manager.callTool("list_reminders", {});
    return typeof res === "string" ? res : JSON.stringify(res);
  }
  return null;
}
