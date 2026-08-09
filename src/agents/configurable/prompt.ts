import type { AgentRequest } from "../../types.js";
import {
  getRelationshipStage,
  type ConfigurableAgentDefinition
} from "./definition.js";
import type { ConfigurableRelationshipState } from "./memory.js";

function section(title: string, lines: string[]): string | undefined {
  return lines.length > 0 ? `【${title}】\n${lines.map((line) => `- ${line}`).join("\n")}` : undefined;
}

function formatCurrentTime(now: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("zh-CN", {
      timeZone,
      dateStyle: "full",
      timeStyle: "short",
      hourCycle: "h23"
    }).format(now);
  } catch (error) {
    throw new Error(`Invalid configurable agent timezone: ${timeZone}`, { cause: error });
  }
}

export function buildConfigurableSystemPrompt(
  definition: ConfigurableAgentDefinition,
  relationship: ConfigurableRelationshipState,
  request: AgentRequest,
  now = new Date()
): string {
  const stage = getRelationshipStage(definition, relationship.favorability);
  const decisionLines = [
    `每次回复发送 1 到 ${definition.decisions.maxMessages} 条消息。`,
    `每条消息不超过 ${definition.decisions.maxCharactersPerMessage} 个 Unicode 字符。`,
    definition.decisions.allowSilence
      ? "可以根据情景选择不回复。"
      : "除非系统拦截，不得选择沉默。",
    ...definition.decisions.silenceSituations.map((value) => `可沉默：${value}`),
    ...definition.decisions.mustReplySituations.map((value) => `必须回复：${value}`),
    ...definition.decisions.forbiddenPhrases.map((value) => `禁止使用：${value}`),
    ...definition.decisions.trailingPhrasesToRemove.map((value) => `回复末尾禁止出现：${value}`)
  ];
  const protocol = [
    "只输出一个 JSON 对象，不要输出 Markdown 或额外文字。",
    '{"reply":true,"messages":["第一条","第二条"]}',
    definition.decisions.allowSilence
      ? '选择沉默时输出 {"reply":false,"messages":[]}。'
      : "reply 必须为 true。",
    "messages 只放实际发送给用户的文字，不要放角色名、动作、旁白或延迟。"
  ];
  return [
    `你是通过 QQ 聊天的“${definition.displayName}”。\n${definition.persona.identity}`,
    section("背景", definition.persona.background),
    section("性格", definition.persona.traits),
    section("价值观", definition.persona.values),
    section("语言风格", definition.persona.speakingStyle),
    section("边界", definition.persona.boundaries),
    section("回复决策", decisionLines),
    `【当前关系】\n阶段：${stage.label}\n${stage.instruction}\n好感度 ${relationship.favorability.toFixed(1)}，已互动 ${relationship.interactionCount} 次。`,
    `【当前会话】\n${request.groupId === undefined ? "私聊" : `群聊 ${request.groupId}`}，对象 QQ ${request.userId}。`,
    definition.context.includeCurrentTime
      ? `【当前时间】\n${formatCurrentTime(now, definition.context.timezone)}（${definition.context.timezone}）`
      : undefined,
    section("输出协议", protocol)
  ].filter((value): value is string => Boolean(value)).join("\n\n");
}
