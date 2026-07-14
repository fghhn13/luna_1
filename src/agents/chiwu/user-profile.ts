import { extractJsonObject } from "../../plugins/human-chat/index.js";

export const USER_PROFILE_CATEGORIES = [
  "preference",
  "habit",
  "goal",
  "communication_style",
  "stable_context"
] as const;

export type UserProfileCategory = typeof USER_PROFILE_CATEGORIES[number];

export type UserProfileUpdate = {
  content: string;
  category: UserProfileCategory;
  confidence: number;
  inferred: boolean;
};

export type StoredUserProfileItem = UserProfileUpdate & {
  createdAt: string;
  updatedAt: string;
};

const CATEGORY_SET = new Set<string>(USER_PROFILE_CATEGORIES);
const FORBIDDEN_CONTENT = /(?:诊断|抑郁症|精神病|政治立场|党派|宗教|性取向|性生活|身份证|银行卡|精确地址|家庭住址|收入|存款|债务)/u;
const CATEGORY_ALIASES: Record<string, UserProfileCategory> = {
  preference: "preference",
  偏好: "preference",
  habit: "habit",
  习惯: "habit",
  goal: "goal",
  目标: "goal",
  communication_style: "communication_style",
  沟通: "communication_style",
  沟通方式: "communication_style",
  stable_context: "stable_context",
  背景: "stable_context",
  稳定背景: "stable_context"
};

export function createManualProfileUpdate(
  categoryInput: string,
  contentInput: string
): UserProfileUpdate | undefined {
  const category = CATEGORY_ALIASES[categoryInput.toLocaleLowerCase("zh-CN")];
  const content = contentInput.trim().replace(/\s+/gu, " ");
  if (!category || !content || Array.from(content).length > 80 || FORBIDDEN_CONTENT.test(content)) {
    return undefined;
  }
  return { content, category, confidence: 0.95, inferred: false };
}

export function parseUserProfileUpdates(raw: string): UserProfileUpdate[] {
  const object = extractJsonObject(raw);
  const values = object?.profile_updates;
  if (!Array.isArray(values)) return [];

  const updates: UserProfileUpdate[] = [];
  for (const value of values) {
    if (!value || typeof value !== "object") continue;
    const item = value as Record<string, unknown>;
    const content = typeof item.content === "string" ? item.content.trim() : "";
    const category = typeof item.category === "string" ? item.category : "";
    const inferred = item.inferred === true;
    const requestedConfidence = typeof item.confidence === "number" ? item.confidence : 0;
    if (!content || Array.from(content).length > 80 || FORBIDDEN_CONTENT.test(content)) continue;
    if (!CATEGORY_SET.has(category)) continue;
    updates.push({
      content,
      category: category as UserProfileCategory,
      confidence: Math.max(0.5, Math.min(inferred ? 0.7 : 0.95, requestedConfidence)),
      inferred
    });
    if (updates.length >= 2) break;
  }
  return updates;
}

export function formatUserProfile(items: StoredUserProfileItem[]): string {
  if (items.length === 0) return "暂无可靠的对象画像。不要为了填满画像而猜测。";
  return items
    .slice(0, 12)
    .map((item) => `- ${item.content}（${item.inferred ? "轻度推测" : "用户明确表达"}，置信度 ${item.confidence.toFixed(2)}）`)
    .join("\n");
}
