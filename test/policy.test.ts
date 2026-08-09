import assert from "node:assert/strict";
import test from "node:test";
import { buildElenaUserContent } from "../src/agents/elena/types.js";
import { loadConfig } from "../src/config.js";
import { authorize, extractMessageContent, extractText } from "../src/policy.js";

const config = loadConfig({
  ONEBOT_ACCESS_TOKEN: "1234567890abcdef",
  ALLOWED_USER_IDS: "10001",
  ALLOWED_GROUP_IDS: "20001"
});

test("extracts text segments", () => {
  assert.equal(extractText([{ type: "at", data: { qq: "42" } }, { type: "text", data: { text: " hello " } }]), "hello");
});

test("extracts faces and image urls for vision", () => {
  const extracted = extractMessageContent([
    { type: "face", data: { id: "178" } },
    { type: "text", data: { text: "看看这张" } },
    { type: "image", data: { url: "https://example.com/a.jpg", file: "local-cache" } },
    { type: "mface", data: { summary: "[惊喜]", url: "https://example.com/sticker.png" } }
  ]);
  assert.equal(extracted.text, "[QQ表情:178]看看这张[图片][惊喜]");
  assert.deepEqual(extracted.imageUrls, [
    "https://example.com/a.jpg",
    "https://example.com/sticker.png"
  ]);
});

test("image-only messages keep a text placeholder", () => {
  const extracted = extractMessageContent([
    { type: "image", data: { url: "https://example.com/only.png" } }
  ]);
  assert.equal(extracted.text, "[图片]");
  assert.deepEqual(extracted.imageUrls, ["https://example.com/only.png"]);
});

test("elena user content becomes multimodal parts when images exist", () => {
  const content = buildElenaUserContent("这啥", ["data:image/png;base64,abc"]);
  assert.deepEqual(content, [
    { type: "text", text: "这啥" },
    { type: "image_url", image_url: { url: "data:image/png;base64,abc" } }
  ]);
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

test("generic OpenAI and command settings override legacy compatibility values", () => {
  const generic = loadConfig({
    ONEBOT_ACCESS_TOKEN: "1234567890abcdef",
    ALLOWED_USER_IDS: "10001,10002",
    AGENT_COMMAND_USER_IDS: "10002",
    CHIWU_COMMAND_USER_IDS: "10001",
    OPENAI_BASE_URL: "https://api.example.com/v1",
    OPENAI_API_KEY: "generic-key",
    OPENAI_MODEL: "generic-model",
    NANA3_OPENAI_BASE_URL: "https://legacy.example.com/v1",
    NANA3_OPENAI_API_KEY: "legacy-key",
    NANA3_OPENAI_MODEL: "legacy-model"
  });
  assert.deepEqual([...generic.commandUserIds], ["10002"]);
  assert.equal(generic.openAIBaseUrl, "https://api.example.com/v1");
  assert.equal(generic.openAIApiKey, "generic-key");
  assert.equal(generic.openAIModel, "generic-model");
});
