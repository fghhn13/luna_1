import assert from "node:assert/strict";
import test from "node:test";
import { combineBufferedTexts, SessionMessageBuffer } from "../src/session-message-buffer.js";

const tick = () => new Promise((resolve) => setTimeout(resolve, 10));

test("message buffer combines messages within one session", async () => {
  const batches: Array<{ sessionId: string; values: string[] }> = [];
  const buffer = new SessionMessageBuffer<string>({
    idleMs: 1000,
    maxWaitMs: 2000,
    maxMessages: 8,
    maxCharacters: 500,
    getText: (value) => value,
    async onFlush(sessionId, values) { batches.push({ sessionId, values }); }
  });
  buffer.add("private:1", "我今天");
  buffer.add("private:1", "有点累");
  buffer.flushNow("private:1");
  await tick();

  assert.deepEqual(batches, [{ sessionId: "private:1", values: ["我今天", "有点累"] }]);
  assert.equal(combineBufferedTexts(batches[0]?.values ?? []), "用户连续发送了 2 条消息：\n1. 我今天\n2. 有点累");
});

test("message buffers are independent between sessions", async () => {
  const flushed: string[] = [];
  const buffer = new SessionMessageBuffer<string>({
    idleMs: 1000,
    maxWaitMs: 2000,
    maxMessages: 8,
    maxCharacters: 500,
    getText: (value) => value,
    async onFlush(sessionId) { flushed.push(sessionId); }
  });
  buffer.add("private:1", "a");
  buffer.add("private:2", "b");
  buffer.flushNow("private:1");
  await tick();
  assert.deepEqual(flushed, ["private:1"]);
  buffer.flushNow("private:2");
  await tick();
  assert.deepEqual(flushed, ["private:1", "private:2"]);
});

test("commands flush immediately after an existing batch", async () => {
  const batches: string[][] = [];
  const buffer = new SessionMessageBuffer<string>({
    idleMs: 1000,
    maxWaitMs: 2000,
    maxMessages: 8,
    maxCharacters: 500,
    getText: (value) => value,
    async onFlush(_sessionId, values) { batches.push(values); }
  });
  buffer.add("private:1", "before");
  buffer.add("private:1", "/status", true);
  await tick();
  assert.deepEqual(batches, [["before"], ["/status"]]);
});
