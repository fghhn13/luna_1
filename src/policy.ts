import type { Config } from "./config.js";
import type { OneBotMessageEvent, OneBotMessageSegment } from "./types.js";

export type ExtractedIncomingMessage = {
  text: string;
  imageUrls: string[];
};

function pickHttpUrl(data: Record<string, unknown>): string | undefined {
  for (const key of ["url", "file"]) {
    const value = data[key];
    if (typeof value === "string" && /^https?:\/\//i.test(value)) {
      return value;
    }
  }
  return undefined;
}

function describeFace(data: Record<string, unknown>): string {
  const id = data.id ?? data.face_id;
  return id === undefined ? "[QQ表情]" : `[QQ表情:${String(id)}]`;
}

function describeMarketFace(data: Record<string, unknown>): string {
  const summary = data.summary;
  if (typeof summary === "string" && summary.trim()) return summary.trim();
  const name = data.name ?? data.emoji_id ?? data.emojiId;
  if (name !== undefined && String(name).trim()) return `[表情包:${String(name)}]`;
  return "[表情包]";
}

export function extractMessageContent(
  message: OneBotMessageEvent["message"]
): ExtractedIncomingMessage {
  if (typeof message === "string") {
    return { text: message.trim(), imageUrls: [] };
  }

  const textParts: string[] = [];
  const imageUrls: string[] = [];

  for (const part of message) {
    switch (part.type) {
      case "text":
        textParts.push(String(part.data.text ?? ""));
        break;
      case "face":
        textParts.push(describeFace(part.data));
        break;
      case "mface":
      case "marketface": {
        textParts.push(describeMarketFace(part.data));
        const url = pickHttpUrl(part.data);
        if (url) imageUrls.push(url);
        break;
      }
      case "image": {
        textParts.push("[图片]");
        const url = pickHttpUrl(part.data);
        if (url) imageUrls.push(url);
        break;
      }
      case "emoji": {
        const text = part.data.text ?? part.data.id;
        textParts.push(text === undefined ? "[emoji]" : String(text));
        break;
      }
      default:
        break;
    }
  }

  const uniqueUrls = [...new Set(imageUrls)];
  const text = textParts.join("").trim() || (uniqueUrls.length > 0 ? "[图片]" : "");
  return { text, imageUrls: uniqueUrls };
}

export function extractText(message: OneBotMessageEvent["message"]): string {
  return extractMessageContent(message).text;
}

function isMentioned(message: OneBotMessageEvent["message"], selfId: string): boolean {
  if (!Array.isArray(message)) return false;
  return message.some((part: OneBotMessageSegment) =>
    part.type === "at" && String(part.data.qq ?? "") === selfId
  );
}

export function authorize(event: OneBotMessageEvent, config: Config): boolean {
  const userId = String(event.user_id);
  if (!config.allowedUserIds.has(userId)) return false;
  if (event.message_type === "private") return true;
  const groupId = String(event.group_id ?? "");
  if (!config.allowedGroupIds.has(groupId)) return false;
  return !config.requireGroupMention || isMentioned(event.message, String(event.self_id));
}
