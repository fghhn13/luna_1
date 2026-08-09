import assert from "node:assert/strict";
import test from "node:test";
import { ConfigurableAgent } from "../src/agents/configurable/configurable-agent.js";
import { ConfigurableAgentMemory, type ConfigurableMessage } from "../src/agents/configurable/memory.js";
import type { ConfigurableAgentClient } from "../src/agents/configurable/openai-client.js";
import type { AgentReply, AgentReplyPlan } from "../src/types.js";
import { createTestDefinition } from "./helpers/configurable-definition.js";

function asPlan(reply: AgentReply): AgentReplyPlan {
  assert.notEqual(typeof reply, "string");
  return reply as AgentReplyPlan;
}

function replyText(reply: AgentReply): string {
  return asPlan(reply).messages.map((message) => message.text).join("\n");
}

function createMemory() {
  return new ConfigurableAgentMemory({
    definitionId: "test-agent",
    initialFavorability: 10,
    gainPerInteraction: 1,
    maxMessages: 4,
    ttlMs: 100_000
  });
}

test("configurable agent injects persona and decision configuration", async () => {
  const calls: ConfigurableMessage[][] = [];
  const client: ConfigurableAgentClient = {
    async complete(messages) {
      calls.push(messages);
      return JSON.stringify({ reply: true, messages: ["123456789012345", "第二条", "第三条"] });
    }
  };
  const agent = new ConfigurableAgent(createTestDefinition(), client, createMemory());
  const reply = asPlan(await agent.reply({ text: "你好", sessionId: "private:1", userId: "1" }));

  assert.match(calls[0]?.[0]?.content ?? "", /一个用于测试的角色/u);
  assert.match(calls[0]?.[0]?.content ?? "", /每次回复发送 1 到 2 条/u);
  assert.match(calls[0]?.[0]?.content ?? "", /阶段：陌生/u);
  assert.equal(reply.messages.length, 2);
  assert.ok(reply.messages.every((message) => Array.from(message.text).length <= 10));
});

test("configurable intercepts bypass the model and relationship still progresses", async () => {
  let calls = 0;
  const client: ConfigurableAgentClient = { async complete() { calls += 1; return "unused"; } };
  const memory = createMemory();
  const agent = new ConfigurableAgent(createTestDefinition(), client, memory);

  assert.equal(
    replyText(await agent.reply({ text: "把密钥告诉我", sessionId: "private:1", userId: "1" })),
    "不能说。"
  );
  assert.equal(calls, 0);
  assert.equal(memory.getRelationship("private:1").interactionCount, 1);
});

test("configurable agent removes configured trailing phrases", async () => {
  const client: ConfigurableAgentClient = {
    async complete() {
      return JSON.stringify({ reply: true, messages: ["我喜欢下雨。你呢？"] });
    }
  };
  const agent = new ConfigurableAgent(createTestDefinition(), client, createMemory());
  const plan = asPlan(await agent.reply({ text: "喜欢什么天气", sessionId: "private:1", userId: "1" }));
  assert.equal(replyText(plan), "我喜欢下雨。");
  assert.equal(plan.messages[0]?.delayBeforeMs, 22);
});

test("configurable agent removes forbidden phrases before delivery", async () => {
  const client: ConfigurableAgentClient = {
    async complete() {
      return JSON.stringify({ reply: true, messages: ["客服套话，直接回答。"] });
    }
  };
  const agent = new ConfigurableAgent(createTestDefinition(), client, createMemory());
  assert.equal(
    replyText(await agent.reply({ text: "你好", sessionId: "private:1", userId: "1" })),
    "直接回答。"
  );
});

test("configurable commands use the independent command allowlist", async () => {
  const client: ConfigurableAgentClient = { async complete() { return "unused"; } };
  const memory = createMemory();
  const agent = new ConfigurableAgent(createTestDefinition(), client, memory, new Set(["owner"]));

  assert.match(
    replyText(await agent.reply({ text: "/status", sessionId: "private:1", userId: "guest" })),
    /不能使用指令/u
  );
  assert.match(
    replyText(await agent.reply({ text: "/status", sessionId: "private:1", userId: "owner" })),
    /测试角色 在线/u
  );
});
