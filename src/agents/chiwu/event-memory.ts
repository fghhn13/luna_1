import { extractJsonObject } from "../../plugins/human-chat/index.js";

export const EVENT_MEMORY_TYPES = [
  "future_event",
  "past_event",
  "ongoing_situation",
  "commitment",
  "important_context"
] as const;

export type EventMemoryType = typeof EVENT_MEMORY_TYPES[number];

export type EventMemoryUpdate = {
  content: string;
  type: EventMemoryType;
  keywords: string[];
  importance: number;
  confidence: number;
  expiresInDays: number;
};

export type StoredEventMemory = Omit<EventMemoryUpdate, "expiresInDays"> & {
  id: string;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
};

const TYPE_SET = new Set<string>(EVENT_MEMORY_TYPES);
const SENSITIVE_CONTENT = /(?:诊断|抑郁症|精神病|政治立场|党派|宗教|性取向|性生活|身份证|银行卡|精确地址|家庭住址|收入|存款|债务)/u;
const GENERIC_TERMS = new Set(["用户", "今天", "明天", "最近", "事情", "这个", "那个", "然后", "还是"]);

function normalize(value: string): string {
  return value.toLocaleLowerCase("zh-CN").replace(/[\s，。！？、,.!?;；:："“”'‘’（）()]/gu, "");
}

function grams(value: string): Set<string> {
  const compact = normalize(value);
  const result = new Set<string>();
  for (let index = 0; index < compact.length - 1; index += 1) {
    const gram = compact.slice(index, index + 2);
    if (!GENERIC_TERMS.has(gram)) result.add(gram);
  }
  for (const token of value.toLocaleLowerCase("zh-CN").match(/[a-z0-9]{3,}/gu) ?? []) {
    result.add(token);
  }
  return result;
}

export function parseConversationSummary(raw: string): string | undefined {
  const object = extractJsonObject(raw);
  const value = object?.conversation_summary;
  if (typeof value !== "string") return undefined;
  const summary = value.trim().replace(/\s+/gu, " ");
  if (!summary || !isSafeLongTermMemoryContent(summary)) return undefined;
  return Array.from(summary).slice(0, 600).join("");
}

export function isSafeLongTermMemoryContent(content: string): boolean {
  return !SENSITIVE_CONTENT.test(content);
}

export function parseEventMemoryUpdates(raw: string): EventMemoryUpdate[] {
  const object = extractJsonObject(raw);
  const values = object?.event_memory_updates;
  if (!Array.isArray(values)) return [];

  const updates: EventMemoryUpdate[] = [];
  for (const value of values) {
    if (!value || typeof value !== "object") continue;
    const item = value as Record<string, unknown>;
    const content = typeof item.content === "string" ? item.content.trim() : "";
    const type = typeof item.type === "string" ? item.type : "";
    if (!content || Array.from(content).length > 120 || SENSITIVE_CONTENT.test(content)) continue;
    if (!TYPE_SET.has(type)) continue;

    const keywords = Array.isArray(item.keywords)
      ? item.keywords
        .filter((keyword): keyword is string => typeof keyword === "string")
        .map((keyword) => keyword.trim())
        .filter((keyword) => keyword.length >= 2 && keyword.length <= 20 && !SENSITIVE_CONTENT.test(keyword))
        .slice(0, 5)
      : [];
    const importance = typeof item.importance === "number" ? item.importance : 0;
    const confidence = typeof item.confidence === "number" ? item.confidence : 0;
    const expiresInDays = typeof item.expires_in_days === "number" ? item.expires_in_days : 0;
    if (keywords.length === 0 || importance < 0.5 || confidence < 0.6) continue;
    if (!Number.isFinite(expiresInDays) || expiresInDays < 1) continue;

    updates.push({
      content,
      type: type as EventMemoryType,
      keywords: [...new Set(keywords)],
      importance: Math.min(1, importance),
      confidence: Math.min(0.95, confidence),
      expiresInDays: Math.min(365, Math.ceil(expiresInDays))
    });
    if (updates.length >= 3) break;
  }
  return updates;
}

export function retrieveRelevantEvents(
  events: StoredEventMemory[],
  query: string,
  now: number,
  limit = 4
): StoredEventMemory[] {
  const normalizedQuery = normalize(query);
  const queryGrams = grams(query);
  return events
    .filter((event) => Date.parse(event.expiresAt) > now)
    .map((event) => {
      let relevance = 0;
      for (const keyword of event.keywords) {
        const normalizedKeyword = normalize(keyword);
        if (normalizedKeyword && normalizedQuery.includes(normalizedKeyword)) relevance += 6;
      }
      for (const gram of grams(event.content)) {
        if (queryGrams.has(gram)) relevance += 1;
      }
      return { event, relevance };
    })
    .filter(({ relevance }) => relevance >= 2)
    .sort((left, right) =>
      right.relevance - left.relevance ||
      right.event.importance - left.event.importance ||
      Date.parse(right.event.updatedAt) - Date.parse(left.event.updatedAt)
    )
    .slice(0, Math.max(0, limit))
    .map(({ event }) => ({ ...event, keywords: [...event.keywords] }));
}

export function formatEventMemories(events: StoredEventMemory[]): string {
  if (events.length === 0) return "本轮没有召回到相关事件。";
  return events.map((event) => `- ${event.content}`).join("\n");
}
