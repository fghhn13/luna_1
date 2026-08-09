import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateTypingDelay,
  createHumanChatReply,
  parseHumanChatResponse,
  splitHumanMessage
} from "../src/plugins/human-chat/index.js";

test("human-chat plugin accepts an intentional no-reply decision", () => {
  const plan = parseHumanChatResponse('{"reply":false,"messages":[]}');
  assert.equal(plan.skipped, true);
  assert.deepEqual(plan.messages, []);
});

test("human-chat plugin keeps 1 to 6 short messages", () => {
  const plan = parseHumanChatResponse(JSON.stringify({
    reply: true,
    messages: ["一", "二", "三", "四", "五", "六", "七"]
  }));
  assert.equal(plan.skipped, false);
  assert.equal(plan.messages.length, 6);
  assert.ok(plan.messages.every((message) => Array.from(message.text).length <= 30));
});

test("human-chat plugin splits long text into at most 30 characters", () => {
  const messages = splitHumanMessage("这是一段很长的话。它应该更像真人一样被拆成几条短消息，而不是整个塞进一个巨大气泡里。后面的内容也要受到总条数限制。");
  assert.ok(messages.length >= 2 && messages.length <= 6);
  assert.ok(messages.every((message) => Array.from(message).length <= 30));
});

test("human-chat typing delay grows with message length and has a cap", () => {
  assert.ok(calculateTypingDelay("这句话更长一点") > calculateTypingDelay("短"));
  assert.equal(calculateTypingDelay("长".repeat(100)), 3200);
});

test("human-chat command replies follow the same delivery constraints", () => {
  const plan = createHumanChatReply("在线。这里是一段需要拆开发送的状态说明，因为单条消息不能超过三十个字。");
  assert.ok(plan.messages.length >= 2 && plan.messages.length <= 6);
  assert.ok(plan.messages.every((message) => Array.from(message.text).length <= 30));
  assert.ok(plan.messages.every((message) => message.delayBeforeMs > 0));
});

test("human-chat plugin accepts per-agent delivery limits", () => {
  const plan = parseHumanChatResponse(
    JSON.stringify({ reply: true, messages: ["123456789", "abcdefghij", "不会发送"] }),
    {
      maxMessages: 2,
      maxMessageCharacters: 5,
      typingBaseMs: 10,
      typingPerCharacterMs: 2,
      typingMaxMs: 100
    }
  );
  assert.equal(plan.messages.length, 2);
  assert.ok(plan.messages.every((message) => Array.from(message.text).length <= 5));
  assert.equal(plan.messages[0]?.delayBeforeMs, 20);
});
