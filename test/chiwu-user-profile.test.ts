import assert from "node:assert/strict";
import test from "node:test";
import {
  createManualProfileUpdate,
  parseUserProfileUpdates
} from "../src/agents/chiwu/user-profile.js";

test("profile parser accepts at most two low-risk updates and caps inference confidence", () => {
  const updates = parseUserProfileUpdates(JSON.stringify({
    reply: true,
    messages: ["知道了。"],
    profile_updates: [
      { content: "用户喜欢科幻小说", category: "preference", confidence: 0.9, inferred: false },
      { content: "用户可能偏好直接交流", category: "communication_style", confidence: 0.95, inferred: true },
      { content: "不会被读取", category: "habit", confidence: 0.8, inferred: false }
    ]
  }));

  assert.equal(updates.length, 2);
  assert.equal(updates[0]?.confidence, 0.9);
  assert.equal(updates[1]?.confidence, 0.7);
});

test("profile parser rejects sensitive or unsupported inferences", () => {
  const updates = parseUserProfileUpdates(JSON.stringify({
    profile_updates: [
      { content: "用户可能有抑郁症诊断", category: "stable_context", confidence: 0.7, inferred: true },
      { content: "用户的政治立场比较明确", category: "stable_context", confidence: 0.7, inferred: true },
      { content: "用户身份证信息", category: "identity", confidence: 0.9, inferred: false }
    ]
  }));
  assert.deepEqual(updates, []);
});

test("manual profile updates accept aliases and reject sensitive content", () => {
  assert.deepEqual(createManualProfileUpdate("偏好", "喜欢科幻小说"), {
    content: "喜欢科幻小说",
    category: "preference",
    confidence: 0.95,
    inferred: false
  });
  assert.equal(createManualProfileUpdate("偏好", "银行卡信息"), undefined);
  assert.equal(createManualProfileUpdate("未知类别", "普通内容"), undefined);
});
