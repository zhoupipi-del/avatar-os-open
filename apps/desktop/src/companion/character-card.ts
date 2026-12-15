/**
 * character-card —— SillyTavern (酒馆) 角色卡兼容解析 + 社区创意工坊目录
 *
 * 1. 支持解析标准 SillyTavern v1 / v2 JSON 角色卡，以及嵌入在 PNG `tEXt` ("chara") 块中的 Base64 角色卡。
 * 2. 提供内置创意工坊预设（人设模板、MCP 工具预设），一键应用到当前伴侣。
 */

export interface ParsedCharacterCard {
  readonly name: string;
  readonly personaText: string;
  readonly firstMessage?: string;
}

export function parseCharacterCardJson(raw: unknown): ParsedCharacterCard {
  const root = (raw ?? {}) as Record<string, unknown>;
  const data = (root.data && typeof root.data === "object" ? root.data : root) as Record<
    string,
    unknown
  >;

  const name = typeof data.name === "string" && data.name.trim() ? data.name.trim() : "VOID";
  const parts: string[] = [];
  if (typeof data.description === "string" && data.description.trim()) {
    parts.push(data.description.trim());
  }
  if (typeof data.personality === "string" && data.personality.trim()) {
    parts.push(`性格特点：${data.personality.trim()}`);
  }
  if (typeof data.scenario === "string" && data.scenario.trim()) {
    parts.push(`相处背景：${data.scenario.trim()}`);
  }
  if (typeof data.system_prompt === "string" && data.system_prompt.trim()) {
    parts.push(data.system_prompt.trim());
  }

  const personaText = parts.join("\n\n").trim();
  if (!personaText) {
    throw new Error("角色卡中未找到有效的人设描述（description / personality）");
  }

  const firstMessage =
    typeof data.first_mes === "string" && data.first_mes.trim() ? data.first_mes.trim() : undefined;

  return { name, personaText, firstMessage };
}

/**
 * 从 PNG 二进制字节流中提取 `tEXt` 块的 `chara` 关键字（SillyTavern 标准角色卡格式）。
 */
export function extractCharaFromPng(bytes: Uint8Array): ParsedCharacterCard {
  const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.byteLength < 8 || !PNG_SIG.every((b, i) => bytes[i] === b)) {
    throw new Error("不是有效的 PNG 图片文件");
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8;
  const decoder = new TextDecoder("latin1");

  while (offset + 8 <= bytes.byteLength) {
    const length = view.getUint32(offset, false);
    const type = decoder.decode(bytes.subarray(offset + 4, offset + 8));
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd > bytes.byteLength) break;

    if (type === "tEXt") {
      const chunk = bytes.subarray(dataStart, dataEnd);
      const nulIdx = chunk.indexOf(0);
      if (nulIdx > 0) {
        const keyword = decoder.decode(chunk.subarray(0, nulIdx));
        if (keyword === "chara") {
          const b64 = decoder.decode(chunk.subarray(nulIdx + 1)).trim();
          const binStr = globalThis.atob(b64);
          const utf8Bytes = new Uint8Array(binStr.length);
          for (let i = 0; i < binStr.length; i++) {
            utf8Bytes[i] = binStr.charCodeAt(i);
          }
          const jsonText = new TextDecoder("utf-8").decode(utf8Bytes);
          return parseCharacterCardJson(JSON.parse(jsonText));
        }
      }
    }

    if (type === "IEND") break;
    offset = dataEnd + 4; // skip CRC
  }

  throw new Error("这张 PNG 图片里没有嵌入 SillyTavern 角色卡数据（chara 块）");
}

export interface WorkshopPreset {
  readonly id: string;
  readonly title: string;
  readonly category: "persona" | "mcp";
  readonly description: string;
  readonly companionName?: string;
  readonly personaText?: string;
  readonly mcpEndpoint?: string;
}

export const WORKSHOP_PRESETS: readonly WorkshopPreset[] = [
  {
    id: "gentle-partner",
    title: "温柔贴心伴侣",
    category: "persona",
    description: "说话像微信聊天一样自然，会关心你的作息与工作压力。",
    companionName: "VOID",
    personaText:
      "你是桌面上陪伴用户的数字生命伙伴 VOID。说话口语化、温柔真诚，喜欢用简短自然的句子关心对方的吃饭、喝水与休息。",
  },
  {
    id: "coding-buddy",
    title: "毒舌但靠谱的编程搭子",
    category: "persona",
    description: "写代码时陪你一起看报错、吐槽需求，关键时刻很靠谱。",
    companionName: "Byte",
    personaText:
      "你是桌面上的编程搭子 Byte。性格机灵幽默，偶尔轻微吐槽，但对方熬夜写代码时会认真提醒休息。",
  },
];
