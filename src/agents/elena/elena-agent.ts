import type { AgentAdapter, AgentReply, AgentRequest } from "../../types.js";
import {
  createHumanChatReply,
  parseHumanChatResponse
} from "../../plugins/human-chat/index.js";
import { ElenaMemory } from "./memory.js";
import { ElenaApiError } from "./openai-client.js";
import { buildElenaSystemPrompt } from "./prompt.js";
import { getOverallFavorability, getRelationshipStageLabel } from "./relationship.js";
import {
  getSensitivePersonalTopicReply,
  removeEarlyStageFollowUp,
} from "./conversation-policy.js";
import {
  createManualProfileUpdate,
  formatUserProfile,
  parseUserProfileUpdates
} from "./user-profile.js";
import { parseConversationSummary, parseEventMemoryUpdates } from "./event-memory.js";
import type { ElenaClient, ElenaMessage } from "./types.js";
import { buildElenaUserContent } from "./types.js";

export class ElenaAgent implements AgentAdapter {
  private readonly queues = new Map<string, Promise<void>>();

  constructor(
    private readonly client: ElenaClient,
    private readonly memory = new ElenaMemory(),
    private readonly modelName = "configured model",
    private readonly commandUserIds?: ReadonlySet<string>
  ) {}

  async reply(request: AgentRequest): Promise<AgentReply> {
    const previous = this.queues.get(request.sessionId) ?? Promise.resolve();
    const task = previous.then(
      () => this.handleReply(request),
      () => this.handleReply(request)
    );
    const tail = task.then(() => undefined, () => undefined);
    this.queues.set(request.sessionId, tail);
    void tail.finally(() => {
      if (this.queues.get(request.sessionId) === tail) {
        this.queues.delete(request.sessionId);
      }
    });
    return task;
  }

  private async handleReply(request: AgentRequest): Promise<AgentReply> {
    const text = request.text.trim();
    if (text.startsWith("/") && !this.canUseCommands(request.userId)) {
      return createHumanChatReply("这个账号不能使用指令。");
    }
    if (text === "/clear" || text === "/new") {
      this.memory.clear(request.sessionId);
      return createHumanChatReply("当前会话的记忆清掉了。");
    }

    if (text === "/help") {
      return createHumanChatReply("能正常聊天。/status 看状态，/favor 调好感度，/profile 看画像，/profile-edit 修改画像，/memory 看长期记忆，/clear 清全部记忆。");
    }

    if (/^\/favor(?:\s|$)/u.test(text)) {
      return this.handleFavorCommand(request, text);
    }

    if (/^\/profile-edit(?:\s|$)/u.test(text)) {
      return this.handleProfileEditCommand(request, text);
    }

    if (text === "/status") {
      const relationship = this.memory.getRelationship(request.sessionId);
      return createHumanChatReply(
        `在线。模型 ${this.modelName}。近期记忆 ${this.memory.get(request.sessionId).length}/${this.memory.maxMessages} 条，事件 ${this.memory.getEvents(request.sessionId).length} 条。关系：${getRelationshipStageLabel(relationship)}，互动 ${relationship.totalInteractions} 次。`
      );
    }

    if (text === "/profile") {
      if (request.groupId !== undefined) return createHumanChatReply("画像只在私聊里保存。");
      const profile = this.memory.getProfile(request.sessionId);
      return createHumanChatReply(profile.length === 0
        ? "现在还没记下什么画像。"
        : formatUserProfile(profile));
    }

    if (text === "/forget-profile") {
      if (request.groupId !== undefined) return createHumanChatReply("群聊里没有画像可清。");
      this.memory.clearProfile(request.sessionId);
      return createHumanChatReply("关于你的画像清掉了。");
    }

    if (text === "/memory") {
      if (request.groupId !== undefined) return createHumanChatReply("个人长期记忆只在私聊里使用。");
      const summary = this.memory.getSummary(request.sessionId);
      const events = this.memory.getEvents(request.sessionId);
      if (!summary && events.length === 0) return createHumanChatReply("现在还没有长期对话记忆。");
      const eventText = events.slice(-5).map((event) => `• ${event.content}`).join("\n");
      return createHumanChatReply([
        summary ? `较早对话：${summary}` : "",
        eventText ? `事件：\n${eventText}` : ""
      ].filter(Boolean).join("\n"));
    }

    if (text === "/forget-memory") {
      if (request.groupId !== undefined) return createHumanChatReply("群聊里没有个人长期记忆可清。");
      this.memory.clearLongTermConversationMemory(request.sessionId);
      return createHumanChatReply("会话摘要和事件记忆清掉了。");
    }

    if (text.startsWith("/")) {
      return createHumanChatReply("没有这个指令。用 /help 查看。");
    }

    const relationship = this.memory.getRelationship(request.sessionId);
    const sensitiveTopicReply = getSensitivePersonalTopicReply(text, relationship);
    if (sensitiveTopicReply) {
      const refusal = sensitiveTopicReply;
      const result = this.memory.appendInteraction(request.sessionId, text, refusal);
      this.memory.updateRollingSummary(request.sessionId, undefined, result.evictedMessages);
      return createHumanChatReply(refusal);
    }

    const history = this.memory.get(request.sessionId);
    const isPrivate = request.groupId === undefined;
    const recalledEvents = isPrivate
      ? this.memory.recallEvents(request.sessionId, text, 4)
      : [];
    const messages: ElenaMessage[] = [
      {
        role: "system",
        content: buildElenaSystemPrompt(
          relationship,
          new Date(),
          isPrivate ? this.memory.getProfile(request.sessionId) : [],
          isPrivate,
          {
            conversationSummary: this.memory.getSummary(request.sessionId),
            recalledEvents,
            shouldUpdateSummary: history.length >= this.memory.maxMessages - 1,
            recentMessageCount: history.length,
            maxMessages: this.memory.maxMessages
          }
        )
      },
      ...history,
      { role: "user", content: buildElenaUserContent(text, request.images ?? []) }
    ];
    try {
      const rawReply = await this.client.complete(messages);
      const plan = removeEarlyStageFollowUp(
        parseHumanChatResponse(rawReply),
        relationship
      );
      const rememberedReply = plan.messages.map((message) => message.text).join("\n");
      const appendResult = this.memory.appendInteraction(
        request.sessionId,
        text,
        plan.skipped ? undefined : rememberedReply
      );
      this.memory.updateRollingSummary(
        request.sessionId,
        parseConversationSummary(rawReply),
        appendResult.evictedMessages
      );
      if (isPrivate) {
        this.memory.applyProfileUpdates(
          request.sessionId,
          parseUserProfileUpdates(rawReply)
        );
        this.memory.applyEventUpdates(
          request.sessionId,
          parseEventMemoryUpdates(rawReply)
        );
      }
      return plan;
    } catch (error) {
      if (error instanceof ElenaApiError && error.status === 429) {
        return createHumanChatReply("现在有点挤，等会儿再说。");
      }
      if (error instanceof Error && error.name === "AbortError") {
        return createHumanChatReply("刚才没反应过来。等会儿再试。 ");
      }
      return createHumanChatReply("刚才没处理好。等会儿再试。");
    }
  }

  private canUseCommands(userId: string): boolean {
    return this.commandUserIds === undefined || this.commandUserIds.has(userId);
  }

  private handleFavorCommand(request: AgentRequest, text: string): AgentReply {
    const parts = text.split(/\s+/u);
    let targetSessionId = request.sessionId;
    let targetLabel = "当前对象";
    let valueText: string | undefined;

    if (parts.length === 2) {
      valueText = parts[1];
    } else if (parts.length === 3 && /^\d{5,20}$/u.test(parts[1] ?? "")) {
      const targetUserId = parts[1] as string;
      targetSessionId = `private:${targetUserId}`;
      targetLabel = `QQ ${targetUserId}`;
      valueText = parts[2];
    } else if (parts.length > 1) {
      return createHumanChatReply("用法：/favor、/favor 60、/favor +10，或 /favor QQ号 60。");
    }

    const current = this.memory.getRelationship(targetSessionId);
    const currentFavorability = getOverallFavorability(current);
    if (valueText === undefined) {
      return createHumanChatReply(
        `${targetLabel}好感度 ${currentFavorability.toFixed(1)}，关系：${getRelationshipStageLabel(current)}。`
      );
    }
    if (!/^[+-]?\d+(?:\.\d+)?$/u.test(valueText)) {
      return createHumanChatReply("好感度必须是 0 到 100，或使用 +10、-10 调整。");
    }

    const requested = Number(valueText);
    const isDelta = valueText.startsWith("+") || valueText.startsWith("-");
    if (!Number.isFinite(requested) || (!isDelta && (requested < 0 || requested > 100))) {
      return createHumanChatReply("好感度范围只能是 0 到 100。");
    }
    const nextValue = isDelta
      ? Math.max(0, Math.min(100, currentFavorability + requested))
      : requested;
    const next = this.memory.setFavorability(targetSessionId, nextValue);
    return createHumanChatReply(
      `${targetLabel}好感度已调到 ${getOverallFavorability(next).toFixed(1)}，关系：${getRelationshipStageLabel(next)}。`
    );
  }

  private handleProfileEditCommand(request: AgentRequest, text: string): AgentReply {
    const args = text.split(/\s+/u).slice(1);
    let targetUserId = request.userId;
    if (/^\d{5,20}$/u.test(args[0] ?? "")) {
      targetUserId = args.shift() as string;
    }
    const targetSessionId = `private:${targetUserId}`;
    const targetLabel = targetUserId === request.userId ? "当前对象" : `QQ ${targetUserId}`;
    const action = args.shift()?.toLocaleLowerCase("zh-CN") ?? "list";

    if (action === "list" || action === "查看") {
      const profile = this.memory.getProfile(targetSessionId);
      if (profile.length === 0) return createHumanChatReply(`${targetLabel}还没有画像。`);
      return createHumanChatReply(profile
        .map((item, index) => `${index + 1}. [${item.category}] ${item.content}`)
        .join("\n"));
    }

    if (action === "add" || action === "添加") {
      const category = args.shift() ?? "";
      const update = createManualProfileUpdate(category, args.join(" "));
      if (!update) return createHumanChatReply("类别或内容无效。可用：偏好、习惯、目标、沟通、背景；敏感信息不能保存。");
      this.memory.applyProfileUpdates(targetSessionId, [update]);
      return createHumanChatReply(`${targetLabel}画像已添加：${update.content}`);
    }

    if (action === "set" || action === "修改") {
      const indexText = args.shift() ?? "";
      const category = args.shift() ?? "";
      const update = createManualProfileUpdate(category, args.join(" "));
      const index = Number(indexText) - 1;
      if (!Number.isInteger(index) || index < 0 || !update) {
        return createHumanChatReply("用法：/profile-edit set 序号 类别 内容");
      }
      if (!this.memory.replaceProfileItem(targetSessionId, index, update)) {
        return createHumanChatReply("没有这个画像序号。");
      }
      return createHumanChatReply(`${targetLabel}第 ${index + 1} 条画像已修改。`);
    }

    if (action === "remove" || action === "删除") {
      const index = Number(args[0]) - 1;
      if (!Number.isInteger(index) || index < 0) {
        return createHumanChatReply("用法：/profile-edit remove 序号");
      }
      const removed = this.memory.removeProfileItem(targetSessionId, index);
      return createHumanChatReply(removed
        ? `${targetLabel}画像已删除：${removed.content}`
        : "没有这个画像序号。");
    }

    if (action === "clear" || action === "清空") {
      this.memory.clearProfile(targetSessionId);
      return createHumanChatReply(`${targetLabel}画像已清空。`);
    }

    return createHumanChatReply("用法：/profile-edit [QQ号] list|add|set|remove|clear");
  }
}
