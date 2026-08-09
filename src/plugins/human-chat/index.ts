import type { AgentReplyMessage, AgentReplyPlan } from "../../types.js";

export type HumanChatOptions = {
  maxMessageCharacters?: number;
  maxMessages?: number;
  typingBaseMs?: number;
  typingPerCharacterMs?: number;
  typingMaxMs?: number;
};

const DEFAULT_OPTIONS = {
  maxMessageCharacters: 30,
  maxMessages: 6,
  typingBaseMs: 350,
  typingPerCharacterMs: 90,
  typingMaxMs: 3200
};
const SENTENCE_ENDINGS = new Set(["。", "！", "？", "!", "?", "；", ";", "…", "，", ","]);

function characterCount(text: string): number {
  return Array.from(text).length;
}

function resolveOptions(options: HumanChatOptions = {}) {
  return { ...DEFAULT_OPTIONS, ...options };
}

export function calculateTypingDelay(text: string, options: HumanChatOptions = {}): number {
  const resolved = resolveOptions(options);
  return Math.min(
    resolved.typingMaxMs,
    resolved.typingBaseMs + characterCount(text) * resolved.typingPerCharacterMs
  );
}

function takeNaturalChunk(characters: string[], maxMessageCharacters: number): string {
  const limit = Math.min(maxMessageCharacters, characters.length);
  let boundary = -1;
  for (let index = 0; index < limit; index += 1) {
    if (SENTENCE_ENDINGS.has(characters[index] ?? "")) boundary = index + 1;
  }
  const length = boundary >= 8 ? boundary : limit;
  return characters.splice(0, length).join("").trim();
}

export function splitHumanMessage(text: string, options: HumanChatOptions = {}): string[] {
  const resolved = resolveOptions(options);
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) return [];
  const remaining = Array.from(normalized);
  const messages: string[] = [];

  while (remaining.length > 0 && messages.length < resolved.maxMessages) {
    const chunk = takeNaturalChunk(remaining, resolved.maxMessageCharacters);
    if (chunk) messages.push(chunk);
  }

  if (remaining.length > 0 && messages.length > 0) {
    const lastIndex = messages.length - 1;
    const last = Array.from(messages[lastIndex] ?? "");
    if (last.length >= resolved.maxMessageCharacters) {
      last.splice(resolved.maxMessageCharacters - 1);
    }
    messages[lastIndex] = `${last.join("").replace(/[，,；;。.!！?？…]+$/u, "")}…`;
  }
  return messages;
}

function toPlan(messages: string[], options: HumanChatOptions = {}): AgentReplyPlan {
  const resolved = resolveOptions(options);
  const normalized = messages
    .flatMap((message) => splitHumanMessage(message, resolved))
    .filter(Boolean)
    .slice(0, resolved.maxMessages);
  return {
    kind: "message_plan",
    skipped: normalized.length === 0,
    messages: normalized.map<AgentReplyMessage>((text) => ({
      text,
      delayBeforeMs: calculateTypingDelay(text, resolved)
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

export function parseHumanChatResponse(
  raw: string,
  options: HumanChatOptions = {}
): AgentReplyPlan {
  const object = extractJsonObject(raw);
  if (!object) return toPlan([raw], options);
  if (object.reply === false) {
    return { kind: "message_plan", skipped: true, messages: [] };
  }
  const messages = Array.isArray(object.messages)
    ? object.messages.filter((value): value is string => typeof value === "string")
    : [];
  return toPlan(messages, options);
}

export function createHumanChatReply(
  text: string,
  options: HumanChatOptions = {}
): AgentReplyPlan {
  return toPlan([text], options);
}
