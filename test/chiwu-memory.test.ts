import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { ChiwuMemory } from "../src/agents/chiwu/memory.js";

test("Chiwu memory isolates sessions", () => {
  const memory = new ChiwuMemory();
  memory.appendTurn("a", "question a", "answer a");
  memory.appendTurn("b", "question b", "answer b");

  assert.deepEqual(memory.get("a"), [
    { role: "user", content: "question a" },
    { role: "assistant", content: "answer a" }
  ]);
  assert.deepEqual(memory.get("b"), [
    { role: "user", content: "question b" },
    { role: "assistant", content: "answer b" }
  ]);
});

test("Chiwu memory keeps only the configured number of messages", () => {
  const memory = new ChiwuMemory({ maxMessages: 4 });
  memory.appendTurn("a", "q1", "a1");
  memory.appendTurn("a", "q2", "a2");
  memory.appendTurn("a", "q3", "a3");

  assert.deepEqual(memory.get("a"), [
    { role: "user", content: "q2" },
    { role: "assistant", content: "a2" },
    { role: "user", content: "q3" },
    { role: "assistant", content: "a3" }
  ]);
});

test("Chiwu memory clears only the selected session", () => {
  const memory = new ChiwuMemory();
  memory.appendTurn("a", "q", "a");
  memory.appendTurn("b", "q", "b");
  memory.clear("a");

  assert.deepEqual(memory.get("a"), []);
  assert.equal(memory.get("b").length, 2);
});

test("Chiwu memory survives creating a new instance", () => {
  const directory = mkdtempSync(join(tmpdir(), "chiwu-memory-"));
  const storageFile = join(directory, "memory.json");
  try {
    const first = new ChiwuMemory({ storageFile });
    first.appendTurn("private:1", "remember me", "remembered");

    const second = new ChiwuMemory({ storageFile });
    assert.deepEqual(second.get("private:1"), [
      { role: "user", content: "remember me" },
      { role: "assistant", content: "remembered" }
    ]);

    second.clear("private:1");
    const third = new ChiwuMemory({ storageFile });
    assert.deepEqual(third.get("private:1"), []);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("Chiwu memory drops expired sessions when loading", () => {
  const directory = mkdtempSync(join(tmpdir(), "chiwu-memory-"));
  const storageFile = join(directory, "memory.json");
  let now = Date.parse("2026-01-01T00:00:00.000Z");
  try {
    const first = new ChiwuMemory({ storageFile, ttlMs: 1000, now: () => now });
    first.appendTurn("private:1", "old", "reply");
    now += 1001;

    const second = new ChiwuMemory({ storageFile, ttlMs: 1000, now: () => now });
    assert.deepEqual(second.get("private:1"), []);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("Chiwu memory persists relationship state", () => {
  const directory = mkdtempSync(join(tmpdir(), "chiwu-memory-"));
  const storageFile = join(directory, "memory.json");
  try {
    const first = new ChiwuMemory({ storageFile });
    first.appendTurn("private:1", "hello", "hi");
    const beforeRestart = first.getRelationship("private:1");

    const second = new ChiwuMemory({ storageFile });
    const afterRestart = second.getRelationship("private:1");
    assert.deepEqual(afterRestart, beforeRestart);
    assert.equal(afterRestart.totalInteractions, 1);
    assert.equal(afterRestart.familiarity, 6);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("Chiwu memory persists an administrator favorability override", () => {
  const directory = mkdtempSync(join(tmpdir(), "chiwu-memory-"));
  const storageFile = join(directory, "memory.json");
  try {
    const first = new ChiwuMemory({ storageFile });
    const adjusted = first.setFavorability("private:1", 65);
    assert.equal(adjusted.familiarity, 65);
    assert.equal(adjusted.trust, 65);
    assert.equal(adjusted.safety, 65);
    assert.equal(adjusted.closeness, 65);
    assert.equal(adjusted.vigilance, 35);

    assert.deepEqual(new ChiwuMemory({ storageFile }).getRelationship("private:1"), adjusted);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("Chiwu memory migrates a version 1 chat file", () => {
  const directory = mkdtempSync(join(tmpdir(), "chiwu-memory-"));
  const storageFile = join(directory, "memory.json");
  try {
    writeFileSync(storageFile, JSON.stringify({
      version: 1,
      sessions: {
        "private:1": {
          updatedAt: "2026-07-13T00:00:00.000Z",
          messages: [
            { role: "user", content: "old question" },
            { role: "assistant", content: "old answer" }
          ]
        }
      }
    }), "utf8");
    const memory = new ChiwuMemory({
      storageFile,
      ttlMs: 365 * 24 * 60 * 60 * 1000,
      now: () => Date.parse("2026-07-14T00:00:00.000Z")
    });

    assert.equal(memory.getRelationship("private:1").totalInteractions, 1);
    assert.equal(memory.getRelationship("private:1").familiarity, 6);
    memory.appendTurn("private:1", "new question", "new answer");
    assert.equal(memory.getRelationship("private:1").totalInteractions, 2);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("Chiwu memory persists, deduplicates, and clears a private profile", () => {
  const directory = mkdtempSync(join(tmpdir(), "chiwu-memory-"));
  const storageFile = join(directory, "memory.json");
  try {
    const memory = new ChiwuMemory({ storageFile });
    memory.appendTurn("private:1", "我喜欢科幻", "知道了");
    memory.applyProfileUpdates("private:1", [
      { content: "用户喜欢科幻小说", category: "preference", confidence: 0.8, inferred: false },
      { content: "用户喜欢科幻小说", category: "preference", confidence: 0.9, inferred: false }
    ]);
    assert.equal(memory.getProfile("private:1").length, 1);
    assert.equal(memory.getProfile("private:1")[0]?.confidence, 0.9);

    const restarted = new ChiwuMemory({ storageFile });
    assert.equal(restarted.getProfile("private:1").length, 1);
    restarted.clearProfile("private:1");
    assert.deepEqual(new ChiwuMemory({ storageFile }).getProfile("private:1"), []);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("Chiwu memory rolls evicted messages into a persistent summary", () => {
  const directory = mkdtempSync(join(tmpdir(), "chiwu-memory-"));
  const storageFile = join(directory, "memory.json");
  try {
    const memory = new ChiwuMemory({ storageFile, maxMessages: 2 });
    memory.appendTurn("private:1", "q1", "a1");
    const result = memory.appendInteraction("private:1", "q2", "a2");
    assert.deepEqual(result.evictedMessages, [
      { role: "user", content: "q1" },
      { role: "assistant", content: "a1" }
    ]);
    memory.updateRollingSummary("private:1", "用户先前问过 q1，迟雾回答了 a1。", result.evictedMessages);

    assert.equal(
      new ChiwuMemory({ storageFile, maxMessages: 2 }).getSummary("private:1"),
      "用户先前问过 q1，迟雾回答了 a1。"
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("Chiwu memory persists, deduplicates, expires, and recalls events", () => {
  const directory = mkdtempSync(join(tmpdir(), "chiwu-memory-"));
  const storageFile = join(directory, "memory.json");
  let now = Date.parse("2026-07-13T00:00:00.000Z");
  try {
    const memory = new ChiwuMemory({ storageFile, now: () => now });
    memory.appendTurn("private:1", "我周五考试", "知道了");
    memory.applyEventUpdates("private:1", [
      { content: "用户周五参加英语考试", type: "future_event", keywords: ["英语考试", "周五"], importance: 0.8, confidence: 0.9, expiresInDays: 2 },
      { content: "用户周五参加英语考试", type: "future_event", keywords: ["考试"], importance: 0.9, confidence: 0.9, expiresInDays: 2 }
    ]);

    assert.equal(memory.getEvents("private:1").length, 1);
    assert.equal(memory.recallEvents("private:1", "英语考试怎么复习").length, 1);
    assert.equal(new ChiwuMemory({ storageFile, now: () => now }).getEvents("private:1").length, 1);

    now += 2 * 24 * 60 * 60 * 1000 + 1;
    assert.deepEqual(memory.getEvents("private:1"), []);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("rolling summary fallback does not persist sensitive evicted messages", () => {
  const memory = new ChiwuMemory({ maxMessages: 2 });
  memory.appendTurn("private:1", "我的银行卡信息不该保存", "不会保存");
  const result = memory.appendInteraction("private:1", "换个话题", "好");
  memory.updateRollingSummary("private:1", undefined, result.evictedMessages);

  assert.equal(memory.getSummary("private:1"), "迟雾：不会保存");
});

test("Chiwu memory reads version 3 files with empty summary and events", () => {
  const directory = mkdtempSync(join(tmpdir(), "chiwu-memory-"));
  const storageFile = join(directory, "memory.json");
  try {
    writeFileSync(storageFile, JSON.stringify({
      version: 3,
      sessions: {
        "private:1": {
          updatedAt: "2026-07-13T00:00:00.000Z",
          messages: [{ role: "user", content: "旧消息" }],
          profile: []
        }
      }
    }), "utf8");
    const memory = new ChiwuMemory({
      storageFile,
      now: () => Date.parse("2026-07-14T00:00:00.000Z")
    });

    assert.equal(memory.getSummary("private:1"), "");
    assert.deepEqual(memory.getEvents("private:1"), []);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
