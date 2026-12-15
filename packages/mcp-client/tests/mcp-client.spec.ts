import { describe, expect, it, vi } from "vitest";
import { McpHttpTransport, McpToolManager, formatMcpResultText } from "../src/index";

describe("McpToolManager", () => {
  it("registers local tools, formats prompt schema, and executes tool calls safely", async () => {
    const mgr = new McpToolManager();
    mgr.registerLocalTool(
      {
        name: "add_numbers",
        description: "计算两个数字之和",
        inputSchema: {
          type: "object",
          properties: { a: { type: "number" }, b: { type: "number" } },
        },
      },
      (args) => String(Number(args.a) + Number(args.b)),
    );

    expect(mgr.listTools()).toHaveLength(1);
    const prompt = mgr.formatToolsForPrompt();
    expect(prompt).toContain("add_numbers(a, b)");
    expect(prompt).toContain("tool_call");

    const res = await mgr.callTool("add_numbers", { a: 12, b: 30 });
    expect(res.isError).toBeUndefined();
    expect(formatMcpResultText(res)).toBe("42");

    const missing = await mgr.callTool("non_existent", {});
    expect(missing.isError).toBe(true);
    expect(formatMcpResultText(missing)).toContain("未找到");
  });

  it("connects to external HTTP MCP server via JSON-RPC 2.0 (initialize -> tools/list -> tools/call)", async () => {
    const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const req = JSON.parse(String(init?.body ?? "{}")) as { id: number; method: string; params?: any };
      if (req.method === "initialize") {
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: req.id, result: { protocolVersion: "2024-11-05" } }));
      }
      if (req.method === "tools/list") {
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: req.id,
            result: {
              tools: [{ name: "weather_now", description: "查询城市天气", inputSchema: { properties: { city: {} } } }],
            },
          }),
        );
      }
      if (req.method === "tools/call") {
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: req.id,
            result: { content: [{ type: "text", text: `${req.params.arguments.city} 晴 22°C` }] },
          }),
        );
      }
      return new Response("{}", { status: 404 });
    });

    const mgr = new McpToolManager();
    const transport = new McpHttpTransport({
      id: "weather-mcp",
      endpoint: "http://127.0.0.1:8787/mcp",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const tools = await mgr.connectServer(transport);
    expect(tools.map((t) => t.name)).toEqual(["weather_now"]);

    const callRes = await mgr.callTool("weather_now", { city: "杭州" });
    expect(formatMcpResultText(callRes)).toBe("杭州 晴 22°C");
  });
});
