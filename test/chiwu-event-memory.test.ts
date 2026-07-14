import assert from "node:assert/strict";
import test from "node:test";
import {
  parseConversationSummary,
  parseEventMemoryUpdates,
  retrieveRelevantEvents,
  type StoredEventMemory
} from "../src/agents/chiwu/event-memory.js";

test("memory protocol parses a bounded summary and explicit event updates", () => {
  const raw = JSON.stringify({
    reply: true,
    messages: ["知道了。"],
    conversation_summary: "用户正在准备英语考试。",
    event_memory_updates: [{
      content: "用户周五参加英语考试",
      type: "future_event",
      keywords: ["英语考试", "周五"],
      importance: 0.8,
      confidence: 0.9,
      expires_in_days: 7
    }]
  });

  assert.equal(parseConversationSummary(raw), "用户正在准备英语考试。");
  assert.deepEqual(parseEventMemoryUpdates(raw), [{
    content: "用户周五参加英语考试",
    type: "future_event",
    keywords: ["英语考试", "周五"],
    importance: 0.8,
    confidence: 0.9,
    expiresInDays: 7
  }]);
});

test("event parser rejects sensitive and low-confidence memories", () => {
  const raw = JSON.stringify({
    event_memory_updates: [
      { content: "用户银行卡是123", type: "important_context", keywords: ["银行卡"], importance: 1, confidence: 0.9, expires_in_days: 30 },
      { content: "用户可能要考试", type: "future_event", keywords: ["考试"], importance: 0.8, confidence: 0.4, expires_in_days: 7 }
    ]
  });
  assert.deepEqual(parseEventMemoryUpdates(raw), []);
});

test("limited recall returns only relevant, active events", () => {
  const now = Date.parse("2026-07-13T00:00:00.000Z");
  const makeEvent = (content: string, keywords: string[], expiresAt: string): StoredEventMemory => ({
    id: content,
    content,
    type: "future_event",
    keywords,
    importance: 0.8,
    confidence: 0.9,
    createdAt: "2026-07-12T00:00:00.000Z",
    updatedAt: "2026-07-12T00:00:00.000Z",
    expiresAt
  });
  const events = [
    makeEvent("用户周五参加英语考试", ["英语考试", "周五"], "2026-07-20T00:00:00.000Z"),
    makeEvent("用户下个月去旅行", ["旅行"], "2026-08-20T00:00:00.000Z"),
    makeEvent("用户上周参加数学考试", ["数学考试"], "2026-07-12T00:00:00.000Z")
  ];

  assert.deepEqual(
    retrieveRelevantEvents(events, "英语考试要怎么复习", now, 4).map((event) => event.content),
    ["用户周五参加英语考试"]
  );
});
