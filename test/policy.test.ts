import assert from "node:assert/strict";
import test from "node:test";
import { loadConfig } from "../src/config.js";
import { authorize, extractText } from "../src/policy.js";

const config = loadConfig({
  ONEBOT_ACCESS_TOKEN: "1234567890abcdef",
  ALLOWED_USER_IDS: "10001",
  ALLOWED_GROUP_IDS: "20001"
});

test("extracts text segments", () => {
  assert.equal(extractText([{ type: "at", data: { qq: "42" } }, { type: "text", data: { text: " hello " } }]), "hello");
});

test("allows an allowlisted private user", () => {
  assert.equal(authorize({ post_type: "message", message_type: "private", self_id: "42", user_id: "10001", message_id: "1", message: "hi" }, config), true);
});

test("requires group allowlist and mention", () => {
  assert.equal(authorize({ post_type: "message", message_type: "group", self_id: "42", user_id: "10001", group_id: "20001", message_id: "1", message: [{ type: "at", data: { qq: "42" } }] }, config), true);
  assert.equal(authorize({ post_type: "message", message_type: "group", self_id: "42", user_id: "10001", group_id: "20001", message_id: "2", message: "hi" }, config), false);
});

test("uses an explicit command user list and safely falls back for one allowed user", () => {
  assert.deepEqual([...config.commandUserIds], ["10001"]);

  const explicit = loadConfig({
    ONEBOT_ACCESS_TOKEN: "1234567890abcdef",
    ALLOWED_USER_IDS: "10001,10002",
    CHIWU_COMMAND_USER_IDS: "10002"
  });
  assert.deepEqual([...explicit.commandUserIds], ["10002"]);

  const ambiguous = loadConfig({
    ONEBOT_ACCESS_TOKEN: "1234567890abcdef",
    ALLOWED_USER_IDS: "10001,10002"
  });
  assert.deepEqual([...ambiguous.commandUserIds], []);
});
