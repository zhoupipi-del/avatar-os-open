import { describe, expect, it } from "vitest";
import { McpToolManager } from "@avatar-os/mcp-client";
import { tryExecuteQuickDesktopCommand } from "./mcp-bridge";

describe("tryExecuteQuickDesktopCommand", () => {
  it("routes time queries to get_current_time tool", async () => {
    const manager = new McpToolManager();
    manager.registerLocalTool(
      { name: "get_current_time", description: "time", inputSchema: { type: "object", properties: {} } },
      () => JSON.stringify({ local: "2026-12-16 14:40:00" }),
    );
    const out = await tryExecuteQuickDesktopCommand("现在几点", manager);
    expect(out).toContain("2026-12-16");
  });

  it("returns null for normal chat messages", async () => {
    const manager = new McpToolManager();
    const out = await tryExecuteQuickDesktopCommand("今天天气真好", manager);
    expect(out).toBeNull();
  });
});
