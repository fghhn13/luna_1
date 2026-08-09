import assert from "node:assert/strict";
import test from "node:test";
import { ChiwuAgent } from "../src/agents/chiwu/chiwu-agent.js";
import { ChiwuApiError } from "../src/agents/chiwu/openai-client.js";
import { ChiwuMemory } from "../src/agents/chiwu/memory.js";
import type { ChiwuClient, ChiwuMessage } from "../src/agents/chiwu/types.js";
import type { AgentReply, AgentReplyPlan } from "../src/types.js";

function asPlan(reply: AgentReply): AgentReplyPlan {
  assert.notEqual(typeof reply, "string");
  return reply as AgentReplyPlan;
}

function replyText(reply: AgentReply): string {
  return asPlan(reply).messages.map((message) => message.text).join("\n");
}

class RecordingClient implements ChiwuClient {
  calls: ChiwuMessage[][] = [];

  async complete(messages: ChiwuMessage[]): Promise<string> {
    this.calls.push(messages);
    return `reply-${this.calls.length}`;
  }
}

const request = {
  text: "hello",
  sessionId: "private:1",
  userId: "1"
};

test("Chiwu sends system prompt and keeps conversation history", async () => {
  const client = new RecordingClient();
  const agent = new ChiwuAgent(client);

  assert.equal(replyText(await agent.reply(request)), "reply-1");
  assert.equal(replyText(await agent.reply({ ...request, text: "again" })), "reply-2");
  assert.equal(client.calls[0]?.[0]?.role, "system");
  assert.deepEqual(client.calls[1]?.slice(1), [
    { role: "user", content: "hello" },
    { role: "assistant", content: "reply-1" },
    { role: "user", content: "again" }
  ]);
});

test("Chiwu clear command does not call the API", async () => {
  const client = new RecordingClient();
  const agent = new ChiwuAgent(client);
  await agent.reply(request);

  assert.equal(replyText(await agent.reply({ ...request, text: "/clear" })), "当前会话的记忆清掉了。");
  assert.equal(client.calls.length, 1);

  await agent.reply({ ...request, text: "fresh" });
  assert.deepEqual(client.calls[1]?.slice(1), [{ role: "user", content: "fresh" }]);
});

test("Chiwu help command does not call the API", async () => {
  const client = new RecordingClient();
  const agent = new ChiwuAgent(client);
  const reply = replyText(await agent.reply({ ...request, text: "/help" }));

  assert.match(reply, /\/clear/);
  assert.equal(client.calls.length, 0);
});

test("Chiwu status reports model and current memory count", async () => {
  const client = new RecordingClient();
  const agent = new ChiwuAgent(client, undefined, "gpt-test");
  await agent.reply(request);

  const reply = replyText(await agent.reply({ ...request, text: "/status" }));
  assert.match(reply, /gpt-test/);
  assert.match(reply, /2\/12/);
  assert.equal(client.calls.length, 1);
});

test("Chiwu converts rate limits, timeouts, and failures to safe replies", async () => {
  const errors = [
    new ChiwuApiError("secret upstream details", 429),
    Object.assign(new Error("timeout"), { name: "AbortError" }),
    new Error("secret generic details")
  ];
  const client: ChiwuClient = {
    async complete() {
      throw errors.shift();
    }
  };
  const agent = new ChiwuAgent(client);

  assert.match(replyText(await agent.reply({ ...request, sessionId: "rate" })), /有点挤/);
  assert.match(replyText(await agent.reply({ ...request, sessionId: "timeout" })), /没反应/);
  assert.match(replyText(await agent.reply({ ...request, sessionId: "failure" })), /没处理好/);
});

test("Chiwu can intentionally stay silent and remembers the incoming message", async () => {
  const responses = [
    JSON.stringify({ reply: false, messages: [] }),
    JSON.stringify({ reply: true, messages: ["又见面了。"] })
  ];
  const calls: ChiwuMessage[][] = [];
  const client: ChiwuClient = {
    async complete(messages) {
      calls.push(messages);
      return responses.shift() ?? "";
    }
  };
  const agent = new ChiwuAgent(client);

  const silent = asPlan(await agent.reply({ ...request, text: "不用回" }));
  assert.equal(silent.skipped, true);
  assert.deepEqual(silent.messages, []);

  await agent.reply({ ...request, text: "还在吗" });
  assert.deepEqual(calls[1]?.slice(1), [
    { role: "user", content: "不用回" },
    { role: "user", content: "还在吗" }
  ]);
});

test("Chiwu blocks personal sensitive questions before calling the API", async () => {
  const client = new RecordingClient();
  const agent = new ChiwuAgent(client);

  const reply = replyText(await agent.reply({
    ...request,
    text: "你的家庭是什么样的？"
  }));
  assert.equal(reply, "这些不想说。");
  assert.equal(client.calls.length, 0);
});

test("Chiwu still answers non-sensitive questions in an early relationship", async () => {
  const client = new RecordingClient();
  const agent = new ChiwuAgent(client);

  assert.equal(
    replyText(await agent.reply({ ...request, text: "一加一等于几？" })),
    "reply-1"
  );
  assert.equal(client.calls.length, 1);
});

test("Chiwu lets trusted relationships discuss non-identifying family experiences", async () => {
  const client = new RecordingClient();
  const memory = new ChiwuMemory();
  memory.setFavorability("private:1", 50);
  const agent = new ChiwuAgent(client, memory);

  assert.equal(
    replyText(await agent.reply({ ...request, text: "你和妈妈的关系怎么样？" })),
    "reply-1"
  );
  assert.equal(client.calls.length, 1);
  assert.match(client.calls[0]?.[0]?.content ?? "", /不要再故意冷淡/u);
});

test("Chiwu keeps identifying details private without a cold close-stage refusal", async () => {
  const client = new RecordingClient();
  const memory = new ChiwuMemory();
  memory.setFavorability("private:1", 70);
  const agent = new ChiwuAgent(client, memory);

  assert.equal(
    replyText(await agent.reply({ ...request, text: "你现在住在哪？" })),
    "这个还是不告诉你，别的可以聊。"
  );
  assert.equal(client.calls.length, 0);
});

test("Chiwu stores profile updates only for private chat", async () => {
  const response = JSON.stringify({
    reply: true,
    messages: ["记住了。"],
    profile_updates: [
      { content: "用户喜欢科幻小说", category: "preference", confidence: 0.9, inferred: false }
    ]
  });
  const client: ChiwuClient = { async complete() { return response; } };
  const memory = new ChiwuMemory();
  const agent = new ChiwuAgent(client, memory);

  await agent.reply({ ...request, sessionId: "private:1" });
  assert.equal(memory.getProfile("private:1").length, 1);

  await agent.reply({ ...request, sessionId: "group:2:user:1", groupId: "2" });
  assert.deepEqual(memory.getProfile("group:2:user:1"), []);
});

test("Chiwu profile commands expose and clear private profile", async () => {
  const memory = new ChiwuMemory();
  memory.appendTurn("private:1", "我喜欢科幻", "知道了");
  memory.applyProfileUpdates("private:1", [
    { content: "用户喜欢科幻小说", category: "preference", confidence: 0.9, inferred: false }
  ]);
  const agent = new ChiwuAgent(new RecordingClient(), memory);

  assert.match(replyText(await agent.reply({ ...request, text: "/profile" })), /科幻小说/);
  assert.match(replyText(await agent.reply({ ...request, text: "/forget-profile" })), /清掉了/);
  assert.deepEqual(memory.getProfile("private:1"), []);
});

test("Chiwu serializes requests in the same session", async () => {
  let active = 0;
  let maxActive = 0;
  const client: ChiwuClient = {
    async complete() {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 10));
      active -= 1;
      return "ok";
    }
  };
  const agent = new ChiwuAgent(client);

  await Promise.all([
    agent.reply({ ...request, text: "first" }),
    agent.reply({ ...request, text: "second" })
  ]);
  assert.equal(maxActive, 1);
});

test("Chiwu stores an event and recalls only the relevant event on the next turn", async () => {
  const responses = [
    JSON.stringify({
      reply: true,
      messages: ["知道了。"],
      conversation_summary: "",
      event_memory_updates: [{
        content: "用户周五参加英语考试",
        type: "future_event",
        keywords: ["英语考试", "周五"],
        importance: 0.8,
        confidence: 0.9,
        expires_in_days: 7
      }]
    }),
    JSON.stringify({ reply: true, messages: ["先看错题。"], conversation_summary: "", event_memory_updates: [] })
  ];
  const calls: ChiwuMessage[][] = [];
  const client: ChiwuClient = {
    async complete(messages) {
      calls.push(messages);
      return responses.shift() ?? "";
    }
  };
  const agent = new ChiwuAgent(client);

  await agent.reply({ ...request, text: "我周五参加英语考试" });
  await agent.reply({ ...request, text: "英语考试怎么复习" });

  assert.match(calls[1]?.[0]?.content ?? "", /用户周五参加英语考试/);
});

test("Chiwu stores a rolling summary when old messages are evicted", async () => {
  const responses = [
    JSON.stringify({ reply: true, messages: ["第一条回复"], conversation_summary: "", event_memory_updates: [] }),
    JSON.stringify({ reply: true, messages: ["第二条回复"], conversation_summary: "用户先前讨论了第一件事。", event_memory_updates: [] }),
    JSON.stringify({ reply: true, messages: ["第三条回复"], conversation_summary: "用户先前讨论了第一和第二件事。", event_memory_updates: [] })
  ];
  const calls: ChiwuMessage[][] = [];
  const client: ChiwuClient = {
    async complete(messages) {
      calls.push(messages);
      return responses.shift() ?? "";
    }
  };
  const memory = new ChiwuMemory({ maxMessages: 2 });
  const agent = new ChiwuAgent(client, memory);

  await agent.reply({ ...request, text: "第一件事" });
  await agent.reply({ ...request, text: "第二件事" });
  assert.equal(memory.getSummary("private:1"), "用户先前讨论了第一件事。");
  await agent.reply({ ...request, text: "第三件事" });

  assert.match(calls[2]?.[0]?.content ?? "", /用户先前讨论了第一件事/);
});

test("Chiwu memory commands inspect and clear summary and events without API calls", async () => {
  const memory = new ChiwuMemory({ maxMessages: 2 });
  memory.appendTurn("private:1", "q1", "a1");
  const result = memory.appendInteraction("private:1", "q2", "a2");
  memory.updateRollingSummary("private:1", "聊过考试。", result.evictedMessages);
  memory.applyEventUpdates("private:1", [
    { content: "用户周五参加考试", type: "future_event", keywords: ["考试"], importance: 0.8, confidence: 0.9, expiresInDays: 7 }
  ]);
  const client = new RecordingClient();
  const agent = new ChiwuAgent(client, memory);

  assert.match(replyText(await agent.reply({ ...request, text: "/memory" })), /聊过考试/);
  assert.match(replyText(await agent.reply({ ...request, text: "/forget-memory" })), /清掉了/);
  assert.equal(memory.getSummary("private:1"), "");
  assert.deepEqual(memory.getEvents("private:1"), []);
  assert.equal(client.calls.length, 0);
});

test("Chiwu commands are available only to configured QQ IDs", async () => {
  const memory = new ChiwuMemory();
  memory.appendTurn("private:1", "旧问题", "旧回复");
  const client = new RecordingClient();
  const agent = new ChiwuAgent(client, memory, "gpt-test", new Set(["owner"]));

  assert.equal(
    replyText(await agent.reply({ ...request, userId: "guest", text: "/clear" })),
    "这个账号不能使用指令。"
  );
  assert.equal(memory.get("private:1").length, 2);

  assert.equal(
    replyText(await agent.reply({ ...request, userId: "owner", text: "/clear" })),
    "当前会话的记忆清掉了。"
  );
  assert.deepEqual(memory.get("private:1"), []);
  assert.equal(client.calls.length, 0);
});

test("unknown slash commands do not reach the model", async () => {
  const client = new RecordingClient();
  const agent = new ChiwuAgent(client, undefined, "gpt-test", new Set(["owner"]));

  assert.match(
    replyText(await agent.reply({ ...request, userId: "owner", text: "/unknown" })),
    /没有这个指令/
  );
  assert.equal(client.calls.length, 0);
});

test("authorized QQ can inspect, set, and increment favorability", async () => {
  const client = new RecordingClient();
  const memory = new ChiwuMemory();
  const agent = new ChiwuAgent(client, memory, "gpt-test", new Set(["owner"]));
  const ownerRequest = { ...request, userId: "owner" };

  assert.match(replyText(await agent.reply({ ...ownerRequest, text: "/favor" })), /好感度 17\.0/);
  assert.match(replyText(await agent.reply({ ...ownerRequest, text: "/favor 60" })), /60\.0.*亲近/);
  assert.equal(memory.getRelationship("private:1").closeness, 60);

  assert.match(replyText(await agent.reply({ ...ownerRequest, text: "/favor +10" })), /70\.0/);
  assert.equal(memory.getRelationship("private:1").vigilance, 30);
  assert.equal(client.calls.length, 0);
});

test("favor command can target another private QQ session and validates range", async () => {
  const client = new RecordingClient();
  const memory = new ChiwuMemory();
  const agent = new ChiwuAgent(client, memory, "gpt-test", new Set(["owner"]));
  const ownerRequest = { ...request, userId: "owner" };

  assert.match(
    replyText(await agent.reply({ ...ownerRequest, text: "/favor 12345 45" })),
    /QQ 12345.*45\.0/
  );
  assert.equal(memory.getRelationship("private:12345").familiarity, 45);
  assert.match(
    replyText(await agent.reply({ ...ownerRequest, text: "/favor 101" })),
    /0 到 100/
  );
  assert.equal(memory.getRelationship("private:1").familiarity, 5);
  assert.equal(client.calls.length, 0);
});

test("authorized QQ can add, edit, list, and remove a target user profile", async () => {
  const client = new RecordingClient();
  const memory = new ChiwuMemory();
  const agent = new ChiwuAgent(client, memory, "gpt-test", new Set(["owner"]));
  const ownerRequest = { ...request, userId: "owner" };

  assert.match(
    replyText(await agent.reply({ ...ownerRequest, text: "/profile-edit 12345 add 偏好 喜欢科幻小说" })),
    /已添加/
  );
  assert.equal(memory.getProfile("private:12345")[0]?.category, "preference");

  assert.match(
    replyText(await agent.reply({ ...ownerRequest, text: "/profile-edit 12345 list" })),
    /喜欢科幻小说/
  );
  assert.match(
    replyText(await agent.reply({ ...ownerRequest, text: "/profile-edit 12345 set 1 习惯 睡前看书" })),
    /已修改/
  );
  assert.equal(memory.getProfile("private:12345")[0]?.content, "睡前看书");

  assert.match(
    replyText(await agent.reply({ ...ownerRequest, text: "/profile-edit 12345 remove 1" })),
    /已删除/
  );
  assert.deepEqual(memory.getProfile("private:12345"), []);
  assert.equal(client.calls.length, 0);
});

test("profile edit command rejects sensitive manual entries", async () => {
  const memory = new ChiwuMemory();
  const agent = new ChiwuAgent(new RecordingClient(), memory, "gpt-test", new Set(["owner"]));

  assert.match(
    replyText(await agent.reply({ ...request, userId: "owner", text: "/profile-edit add 背景 用户的银行卡信息" })),
    /敏感信息不能保存/
  );
  assert.deepEqual(memory.getProfile("private:owner"), []);
});
