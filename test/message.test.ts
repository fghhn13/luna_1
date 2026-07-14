import assert from "node:assert/strict";
import test from "node:test";
import { splitReply } from "../src/message.js";

test("splitReply leaves short text unchanged", () => {
  assert.deepEqual(splitReply("hello", 10), ["hello"]);
});

test("splitReply splits long text without breaking Unicode characters", () => {
  assert.deepEqual(splitReply("甲乙😀丙丁", 3), ["甲乙😀", "丙丁"]);
});

test("splitReply returns no chunks for empty text", () => {
  assert.deepEqual(splitReply(""), []);
});
