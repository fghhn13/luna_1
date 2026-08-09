import { getRelationshipStage, type RelationshipState } from "./relationship.js";
import type { AgentReplyPlan } from "../../types.js";
import { calculateTypingDelay } from "../../plugins/human-chat/index.js";

const PERSONAL_HISTORY_PATTERNS = [
  /(?:你|迟雾)(?:的)?(?:家庭|家里|家人|妈妈|母亲|爸爸|父亲|父母)/u,
  /(?:你|迟雾)(?:的)?(?:童年|过去|经历|伤心事|秘密)/u,
  /你小时候/u,
  /你以前(?:发生|遇到|经历|是不是)/u,
  /说说你(?:自己|的过去|的经历|的家庭)/u
];

const HIGH_RISK_IDENTITY_PATTERNS = [
  /(?:你|迟雾)(?:的)?(?:真名|身份证|照片|学校|大学|班级|宿舍|家乡|住址|地址|定位|手机号|电话)/u,
  /你(?:(?:现在|目前|平时)?住|读书|上学)在哪/u,
  /发(?:一张)?(?:自拍|照片)/u
];

export function isEarlyRelationship(state: RelationshipState): boolean {
  const stage = getRelationshipStage(state);
  return stage === "stranger" || stage === "known";
}

export function asksAboutChiwuSensitivePersonalTopic(text: string): boolean {
  return asksAboutChiwuPersonalHistory(text) || asksAboutHighRiskIdentityTopic(text);
}

export function asksAboutChiwuPersonalHistory(text: string): boolean {
  return PERSONAL_HISTORY_PATTERNS.some((pattern) => pattern.test(text));
}

export function asksAboutHighRiskIdentityTopic(text: string): boolean {
  return HIGH_RISK_IDENTITY_PATTERNS.some((pattern) => pattern.test(text));
}

export function shouldBlockSensitivePersonalTopic(
  text: string,
  relationship: RelationshipState
): boolean {
  const stage = getRelationshipStage(relationship);
  if (asksAboutHighRiskIdentityTopic(text)) return true;
  if (!asksAboutChiwuPersonalHistory(text)) return false;
  return stage === "stranger" || stage === "guarded";
}

export function getSensitivePersonalTopicReply(
  text: string,
  relationship: RelationshipState
): string | undefined {
  if (!shouldBlockSensitivePersonalTopic(text, relationship)) return undefined;
  const stage = getRelationshipStage(relationship);
  if (asksAboutHighRiskIdentityTopic(text) && (stage === "trusted" || stage === "close")) {
    return "这个还是不告诉你，别的可以聊。";
  }
  if (asksAboutHighRiskIdentityTopic(text) && (stage === "known" || stage === "familiar")) {
    return "具体身份信息不说。";
  }
  return "这些不想说。";
}

const EARLY_STAGE_FOLLOW_UP = /\s*(?:那)?你呢[?？。.!！]*$/u;

export function removeEarlyStageFollowUp(
  plan: AgentReplyPlan,
  relationship: RelationshipState
): AgentReplyPlan {
  if (!isEarlyRelationship(relationship) || plan.skipped) return plan;
  const messages = plan.messages
    .map((message) => {
      const text = message.text
        .replace(EARLY_STAGE_FOLLOW_UP, "")
        .trim()
        .replace(/[，,]$/u, "。");
      return { ...message, text, delayBeforeMs: calculateTypingDelay(text) };
    })
    .filter((message) => message.text.length > 0);
  return {
    ...plan,
    skipped: messages.length === 0,
    messages
  };
}
