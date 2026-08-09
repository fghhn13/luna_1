import type { AgentAdapter, AgentReply, AgentReplyPlan, AgentRequest } from "../../types.js";
import {
  calculateTypingDelay,
  createHumanChatReply,
  parseHumanChatResponse,
  type HumanChatOptions
} from "../../plugins/human-chat/index.js";
import { getRelationshipStage, type ConfigurableAgentDefinition } from "./definition.js";
import { ConfigurableAgentMemory, type ConfigurableMessage } from "./memory.js";
import { ConfigurableAgentApiError, type ConfigurableAgentClient } from "./openai-client.js";
import { buildConfigurableSystemPrompt } from "./prompt.js";

function removeConfiguredTrailingPhrases(
  plan: AgentReplyPlan,
  phrases: string[],
  forbiddenPhrases: string[],
  options: HumanChatOptions
): AgentReplyPlan {
  if (plan.skipped) return plan;
  const messages = plan.messages
    .map((message) => {
      let text = message.text.trim();
      for (const phrase of forbiddenPhrases) {
        text = text
          .replaceAll(phrase, "")
          .replace(/\s{2,}/gu, " ")
          .replace(/^[，,。.!！?？；;\s]+/u, "")
          .trim();
      }
      for (const phrase of phrases) {
        const suffix = new RegExp(`\\s*${escapeRegExp(phrase)}[?？。.!！]*$`, "u");
        text = text.replace(suffix, "").trim().replace(/[，,]$/u, "。");
      }
      return { ...message, text, delayBeforeMs: calculateTypingDelay(text, options) };
    })
    .filter((message) => message.text.length > 0);
  return { ...plan, skipped: messages.length === 0, messages };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

export class ConfigurableAgent implements AgentAdapter {
  private readonly queues = new Map<string, Promise<void>>();
  private readonly humanChatOptions: HumanChatOptions;

  constructor(
    private readonly definition: ConfigurableAgentDefinition,
    private readonly client: ConfigurableAgentClient,
    private readonly memory: ConfigurableAgentMemory,
    private readonly commandUserIds: ReadonlySet<string> = new Set()
  ) {
    this.humanChatOptions = {
      maxMessages: definition.decisions.maxMessages,
      maxMessageCharacters: definition.decisions.maxCharactersPerMessage,
      typingBaseMs: definition.decisions.typingDelay.baseMs,
      typingPerCharacterMs: definition.decisions.typingDelay.perCharacterMs,
      typingMaxMs: definition.decisions.typingDelay.maxMs
    };
  }

  async reply(request: AgentRequest): Promise<AgentReply> {
    const previous = this.queues.get(request.sessionId) ?? Promise.resolve();
    const task = previous.then(
      () => this.handleReply(request),
      () => this.handleReply(request)
    );
    const tail = task.then(() => undefined, () => undefined);
    this.queues.set(request.sessionId, tail);
    void tail.finally(() => {
      if (this.queues.get(request.sessionId) === tail) this.queues.delete(request.sessionId);
    });
    return task;
  }

  private async handleReply(request: AgentRequest): Promise<AgentReply> {
    const text = request.text.trim();
    if (text.startsWith("/")) return this.handleCommand(request, text);

    const intercepted = this.definition.intercepts.find((rule) =>
      rule.matchAny.some((keyword) =>
        text.toLocaleLowerCase("zh-CN").includes(keyword.toLocaleLowerCase("zh-CN"))
      )
    );
    if (intercepted) {
      this.memory.appendInteraction(request.sessionId, text, intercepted.reply);
      return createHumanChatReply(intercepted.reply, this.humanChatOptions);
    }

    const relationship = this.memory.getRelationship(request.sessionId);
    const messages: ConfigurableMessage[] = [
      {
        role: "system",
        content: buildConfigurableSystemPrompt(this.definition, relationship, request)
      },
      ...this.memory.getMessages(request.sessionId),
      { role: "user", content: text }
    ];
    try {
      const raw = await this.client.complete(messages);
      let plan = parseHumanChatResponse(raw, this.humanChatOptions);
      if (plan.skipped && !this.definition.decisions.allowSilence) {
        plan = createHumanChatReply(this.definition.decisions.fallbackReply, this.humanChatOptions);
      }
      plan = removeConfiguredTrailingPhrases(
        plan,
        this.definition.decisions.trailingPhrasesToRemove,
        this.definition.decisions.forbiddenPhrases,
        this.humanChatOptions
      );
      const rememberedReply = plan.messages.map((message) => message.text).join("\n");
      this.memory.appendInteraction(
        request.sessionId,
        text,
        plan.skipped ? undefined : rememberedReply
      );
      return plan;
    } catch (error) {
      if (error instanceof ConfigurableAgentApiError && error.status === 429) {
        return createHumanChatReply("现在有点挤，稍后再试。", this.humanChatOptions);
      }
      if (error instanceof Error && error.name === "AbortError") {
        return createHumanChatReply("刚才没有反应过来。", this.humanChatOptions);
      }
      return createHumanChatReply(this.definition.decisions.fallbackReply, this.humanChatOptions);
    }
  }

  private handleCommand(request: AgentRequest, text: string): AgentReply {
    if (!this.commandUserIds.has(request.userId)) {
      return createHumanChatReply("这个账号不能使用指令。", this.humanChatOptions);
    }
    if (text === "/clear" || text === "/new") {
      this.memory.clear(request.sessionId);
      return createHumanChatReply("当前会话记忆已清除。", this.humanChatOptions);
    }
    if (text === "/status") {
      const relationship = this.memory.getRelationship(request.sessionId);
      const stage = getRelationshipStage(this.definition, relationship.favorability);
      return createHumanChatReply(
        `${this.definition.displayName} 在线。关系：${stage.label}，好感度 ${relationship.favorability.toFixed(1)}，互动 ${relationship.interactionCount} 次。`,
        this.humanChatOptions
      );
    }
    if (text === "/help") {
      return createHumanChatReply("可用指令：/status、/clear、/new。", this.humanChatOptions);
    }
    return createHumanChatReply("没有这个指令。", this.humanChatOptions);
  }
}
