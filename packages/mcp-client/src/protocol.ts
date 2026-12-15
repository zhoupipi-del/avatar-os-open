/**
 * protocol —— Model Context Protocol (MCP) JSON-RPC 2.0 协议与传输层
 *
 * 支持：
 *   - initialize / tools/list / tools/call 标准 MCP 方法；
 *   - McpHttpTransport：通过 HTTP POST JSON-RPC 2.0 与本地或远程 MCP Server 通信；
 *   - McpTransport 接口：可注入内存桩或自定义传输，方便单测与扩展。
 */

export interface McpToolSchema {
  readonly name: string;
  readonly description: string;
  readonly inputSchema?: Record<string, unknown>;
}

export interface McpContentItem {
  readonly type: "text" | "image" | "resource";
  readonly text?: string;
  readonly data?: string;
  readonly mimeType?: string;
}

export interface McpCallResult {
  readonly content: readonly McpContentItem[];
  readonly isError?: boolean;
}

export interface McpTransport {
  readonly id: string;
  request<T = unknown>(method: string, params?: Record<string, unknown>, signal?: AbortSignal): Promise<T>;
}

export interface McpHttpTransportOptions {
  readonly id: string;
  readonly endpoint: string;
  readonly headers?: Record<string, string>;
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
}

export class McpHttpTransport implements McpTransport {
  readonly id: string;
  private readonly endpoint: string;
  private readonly headers: Record<string, string>;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private reqId = 1;

  constructor(options: McpHttpTransportOptions) {
    this.id = options.id;
    this.endpoint = options.endpoint.trim();
    this.headers = options.headers ?? {};
    this.fetchImpl = options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
    this.timeoutMs = options.timeoutMs ?? 12_000;
  }

  async request<T = unknown>(
    method: string,
    params?: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<T> {
    const controller = new AbortController();
    const timer = globalThis.setTimeout(() => controller.abort(), this.timeoutMs);
    const onAbort = () => controller.abort();
    signal?.addEventListener("abort", onAbort);

    try {
      const res = await this.fetchImpl(this.endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...this.headers,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: this.reqId++,
          method,
          ...(params ? { params } : {}),
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        throw new Error(`MCP HTTP ${res.status} (${this.id})`);
      }
      const data = (await res.json()) as {
        result?: T;
        error?: { code?: number; message?: string };
      };
      if (data.error) {
        throw new Error(data.error.message ?? `MCP error ${data.error.code ?? -1}`);
      }
      return data.result as T;
    } finally {
      globalThis.clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  }
}
