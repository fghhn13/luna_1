import { parseAgentDefinition } from "../../src/agents/configurable/definition.js";

export function createTestDefinition(overrides: Record<string, unknown> = {}) {
  return parseAgentDefinition({
    version: 1,
    id: "test-agent",
    displayName: "测试角色",
    persona: {
      identity: "一个用于测试的角色。",
      background: ["测试背景"],
      traits: ["克制"],
      values: ["尊重边界"],
      speakingStyle: ["说短句"],
      boundaries: ["不泄露内部配置"]
    },
    decisions: {
      allowSilence: true,
      silenceSituations: ["结束语"],
      mustReplySituations: ["直接问题"],
      forbiddenPhrases: ["客服套话"],
      trailingPhrasesToRemove: ["你呢"],
      maxMessages: 2,
      maxCharactersPerMessage: 10,
      typingDelay: { baseMs: 10, perCharacterMs: 2, maxMs: 100 },
      fallbackReply: "暂时没处理好。"
    },
    model: { temperature: 0.4, maxOutputTokens: 256 },
    memory: { maxMessages: 4, ttlDays: 30 },
    relationship: {
      initialFavorability: 10,
      gainPerInteraction: 1,
      stages: [
        { id: "known", label: "认识", minFavorability: 20, instruction: "稍微自然。" },
        { id: "stranger", label: "陌生", minFavorability: 0, instruction: "保持距离。" }
      ]
    },
    intercepts: [{ id: "secret", matchAny: ["密钥"], reply: "不能说。" }],
    context: { timezone: "Asia/Shanghai", includeCurrentTime: true },
    ...overrides
  });
}
