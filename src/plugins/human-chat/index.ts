import type { AgentReplyMessage, AgentReplyPlan } from "../../types.js";

const MAX_MESSAGE_CHARACTERS = 30;
const MAX_MESSAGES = 6;
const SENTENCE_ENDINGS = new Set(["。", "！", "？", "!", "?", "；", ";", "…", "，", ","]);

function characterCount(text: string): number {
  return Array.from(text).length;
}

export function calculateTypingDelay(text: string): number {
  return Math.min(3200, 350 + characterCount(text) * 90);
}

function takeNaturalChunk(characters: string[]): string {
  const limit = Math.min(MAX_MESSAGE_CHARACTERS, characters.length);
  let boundary = -1;
  for (let index = 0; index < limit; index += 1) {
    if (SENTENCE_ENDINGS.has(characters[index] ?? "")) boundary = index + 1;
  }
  const length = boundary >= 8 ? boundary : limit;
  return characters.splice(0, length).join("").trim();
}

export function splitHumanMessage(text: string): string[] {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) return [];
  const remaining = Array.from(normalized);
  const messages: string[] = [];

  while (remaining.length > 0 && messages.length < MAX_MESSAGES) {
    const chunk = takeNaturalChunk(remaining);
    if (chunk) messages.push(chunk);
  }

  if (remaining.length > 0 && messages.length > 0) {
    const lastIndex = messages.length - 1;
    const last = Array.from(messages[lastIndex] ?? "");
    if (last.length >= MAX_MESSAGE_CHARACTERS) {
      last.splice(MAX_MESSAGE_CHARACTERS - 1);
    }
    messages[lastIndex] = `${last.join("").replace(/[，,；;。.!！?？…]+$/u, "")}…`;
  }
  return messages;
}

function toPlan(messages: string[]): AgentReplyPlan {
  const normalized = messages
    .flatMap((message) => splitHumanMessage(message))
    .filter(Boolean)
    .slice(0, MAX_MESSAGES);
  return {
    kind: "message_plan",
    skipped: normalized.length === 0,
    messages: normalized.map<AgentReplyMessage>((text) => ({
      text,
      delayBeforeMs: calculateTypingDelay(text)
    }))
  };
}

export function extractJsonObject(text: string): Record<string, unknown> | undefined {
  const trimmed = text.trim();
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Some compatible endpoints wrap JSON in prose or Markdown.
  }
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start < 0 || end <= start) return undefined;
  try {
    const parsed = JSON.parse(trimmed.slice(start, end + 1)) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : undefined;
  } catch {
    return undefined;
  }
}

export function parseHumanChatResponse(raw: string): AgentReplyPlan {
  const object = extractJsonObject(raw);
  if (!object) return toPlan([raw]);
  if (object.reply === false) {
    return { kind: "message_plan", skipped: true, messages: [] };
  }
  const messages = Array.isArray(object.messages)
    ? object.messages.filter((value): value is string => typeof value === "string")
    : [];
  return toPlan(messages);
}

export function createHumanChatReply(text: string): AgentReplyPlan {
  return toPlan([text]);
}
