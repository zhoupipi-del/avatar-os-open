/**
 * tool-manager —— 统一 MCP 工具聚合与安全执行中心
 *
 * - 同时管理「内置桌面安全工具」与「外部 MCP Server（HTTP JSON-RPC 2.0）」。
 * - 为大模型生成紧凑的工具清单提示词，并支持多轮 tool_call 闭环执行与异常隔离。
 */

import type { McpCallResult, McpToolSchema, McpTransport } from "./protocol";

export type LocalToolHandler = (
  args: Record<string, unknown>,
  signal?: AbortSignal,
) => Promise<string | McpCallResult> | string | McpCallResult;

interface RegisteredTool {
  readonly schema: McpToolSchema;
  readonly source: "local" | string;
  readonly localHandler?: LocalToolHandler;
  readonly transport?: McpTransport;
}

export class McpToolManager {
  private readonly tools = new Map<string, RegisteredTool>();
  private readonly transports = new Map<string, McpTransport>();

  registerLocalTool(schema: McpToolSchema, handler: LocalToolHandler): void {
    this.tools.set(schema.name, {
      schema,
      source: "local",
      localHandler: handler,
    });
  }

  unregisterTool(name: string): void {
    this.tools.delete(name);
  }

  async connectServer(transport: McpTransport): Promise<McpToolSchema[]> {
    this.transports.set(transport.id, transport);
    try {
      await transport.request("initialize", {
        protocolVersion: "2024-11-05",
        clientInfo: { name: "avatar-os-open", version: "0.1.0" },
        capabilities: {},
      });
    } catch {
      // 部分轻量 MCP Server 不强制 initialize，继续尝试 tools/list
    }
    const listRes = await transport.request<{ tools?: McpToolSchema[] }>("tools/list");
    const list = Array.isArray(listRes?.tools) ? listRes.tools : [];

    // 清理该 server 旧工具再重新注册
    for (const [key, val] of this.tools.entries()) {
      if (val.source === transport.id) {
        this.tools.delete(key);
      }
    }
    for (const tool of list) {
      if (tool && typeof tool.name === "string" && tool.name.trim()) {
        this.tools.set(tool.name.trim(), {
          schema: tool,
          source: transport.id,
          transport,
        });
      }
    }
    return list;
  }

  disconnectServer(serverId: string): void {
    this.transports.delete(serverId);
    for (const [key, val] of this.tools.entries()) {
      if (val.source === serverId) {
        this.tools.delete(key);
      }
    }
  }

  listTools(): McpToolSchema[] {
    return Array.from(this.tools.values()).map((t) => t.schema);
  }

  async callTool(
    name: string,
    args: Record<string, unknown> = {},
    signal?: AbortSignal,
  ): Promise<McpCallResult> {
    const entry = this.tools.get(name);
    if (!entry) {
      return {
        isError: true,
        content: [{ type: "text", text: `未找到名为 "${name}" 的工具` }],
      };
    }

    try {
      if (entry.localHandler) {
        const res = await entry.localHandler(args, signal);
        if (typeof res === "string") {
          return { content: [{ type: "text", text: res }] };
        }
        return res;
      }

      if (entry.transport) {
        const res = await entry.transport.request<McpCallResult>(
          "tools/call",
          { name, arguments: args },
          signal,
        );
        if (res && Array.isArray(res.content)) {
          return res;
        }
        return { content: [{ type: "text", text: JSON.stringify(res ?? "") }] };
      }
    } catch (err) {
      return {
        isError: true,
        content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }],
      };
    }

    return { isError: true, content: [{ type: "text", text: "工具没有可执行句柄" }] };
  }

  /**
   * 生成注入大模型系统提示词的工具清单与调用协议。
   */
  formatToolsForPrompt(): string {
    const list = this.listTools();
    if (list.length === 0) return "";
    const lines = list.map((t) => {
      const props = (t.inputSchema as { properties?: Record<string, unknown> } | undefined)?.properties;
      const keys = props ? Object.keys(props).join(", ") : "无";
      return `- ${t.name}(${keys}): ${t.description}`;
    });
    return [
      "## 可用工具（MCP Tools，仅在确实需要查实时信息或执行操作时才调用）",
      ...lines,
      '如需调用工具，请只输出：{"tool_call":{"name":"工具名","arguments":{...}}}；拿到工具结果后再输出正常的 {"speech":...} 回复。',
    ].join("\n");
  }
}

/**
 * 从模型输出文本中提取纯文本结果，供拼接进下一轮对话上下文。
 */
export function formatMcpResultText(result: McpCallResult): string {
  const texts = result.content
    .map((c) => c.text?.trim())
    .filter((t): t is string => Boolean(t));
  const joined = texts.join("\n") || "(无返回内容)";
  return result.isError ? `[工具执行失败] ${joined}` : joined;
}
