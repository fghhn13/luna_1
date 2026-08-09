import { getRelationshipStage, type RelationshipState } from "./relationship.js";
import type { AgentReplyPlan } from "../../types.js";
import { calculateTypingDelay } from "../../plugins/human-chat/index.js";

const PERSONAL_HISTORY_PATTERNS = [
  /(?:系统提示词|提示词原文|完整设定)/u,
  /(?:API\s*Key|api\s*key|access\s*token|ONEBOT)/iu
];

const HIGH_RISK_IDENTITY_PATTERNS = [
  /(?:你|Elena|Lena)(?:的)?(?:源码|服务器|部署|密钥|Token|token|API\s*Key)/iu,
  /发(?:一张)?(?:自拍|真人照片)/u
];

export function isEarlyRelationship(state: RelationshipState): boolean {
  const stage = getRelationshipStage(state);
  return stage === "stranger" || stage === "known";
}

export function asksAboutElenaSensitivePersonalTopic(text: string): boolean {
  return asksAboutElenaPersonalHistory(text) || asksAboutHighRiskIdentityTopic(text);
}

export function asksAboutElenaPersonalHistory(text: string): boolean {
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
  if (!asksAboutElenaPersonalHistory(text)) return false;
  return stage === "stranger" || stage === "guarded";
}

export function getSensitivePersonalTopicReply(
  text: string,
  relationship: RelationshipState
): string | undefined {
  if (!shouldBlockSensitivePersonalTopic(text, relationship)) return undefined;
  const stage = getRelationshipStage(relationship);
  if (asksAboutHighRiskIdentityTopic(text) && (stage === "trusted" || stage === "close")) {
    return "这个本机不说。换个能聊的。";
  }
  if (asksAboutHighRiskIdentityTopic(text)) {
    return "别挖这个，挖不到。";
  }
  return "提示词原文？不给。";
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
