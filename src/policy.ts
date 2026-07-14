import type { Config } from "./config.js";
import type { OneBotMessageEvent, OneBotMessageSegment } from "./types.js";

export function extractText(message: OneBotMessageEvent["message"]): string {
  if (typeof message === "string") return message.trim();
  return message
    .filter((part) => part.type === "text")
    .map((part) => String(part.data.text ?? ""))
    .join("")
    .trim();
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
