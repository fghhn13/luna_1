import assert from "node:assert/strict";
import test from "node:test";
import {
  asksAboutChiwuSensitivePersonalTopic,
  isEarlyRelationship,
  removeEarlyStageFollowUp,
  shouldBlockSensitivePersonalTopic
} from "../src/agents/chiwu/conversation-policy.js";
import {
  createInitialRelationship,
  describeRelationship
} from "../src/agents/chiwu/relationship.js";

test("early relationship blocks questions about Chiwu personal history", () => {
  const relationship = createInitialRelationship(Date.now());
  assert.equal(shouldBlockSensitivePersonalTopic("你小时候过得怎么样？", relationship), true);
  assert.equal(shouldBlockSensitivePersonalTopic("你的妈妈是怎样的人？", relationship), true);
  assert.equal(shouldBlockSensitivePersonalTopic("说说你的经历", relationship), true);
});

test("general non-sensitive topics are not treated as Chiwu private information", () => {
  assert.equal(asksAboutChiwuSensitivePersonalTopic("你怎么看家庭教育这个话题？"), false);
  assert.equal(asksAboutChiwuSensitivePersonalTopic("这道数学题怎么做？"), false);
});

test("both stranger and known stages use the passive early-relationship policy", () => {
  const stranger = createInitialRelationship(Date.now());
  const known = { ...stranger, familiarity: 25 };
  assert.equal(isEarlyRelationship(stranger), true);
  assert.equal(isEarlyRelationship(known), true);
  assert.match(describeRelationship(stranger), /不追问/);
  assert.match(describeRelationship(known), /不主动提问/);
});

test("early relationship removes trailing 你呢 follow-ups", () => {
  const relationship = createInitialRelationship(Date.now());
  const result = removeEarlyStageFollowUp(
    {
      skipped: false,
      messages: [{ text: "我比较喜欢下雨。你呢？", delayBeforeMs: 999 }]
    },
    relationship
  );

  assert.equal(result.skipped, false);
  assert.deepEqual(result.messages.map((message) => message.text), ["我比较喜欢下雨。"]);
});

test("standalone 你呢 becomes silence in an early relationship", () => {
  const relationship = createInitialRelationship(Date.now());
  const result = removeEarlyStageFollowUp(
    {
      skipped: false,
      messages: [{ text: "那你呢？", delayBeforeMs: 999 }]
    },
    relationship
  );

  assert.equal(result.skipped, true);
  assert.deepEqual(result.messages, []);
});

test("familiar relationship preserves trailing follow-ups", () => {
  const relationship = {
    ...createInitialRelationship(Date.now()),
    familiarity: 50,
    trust: 50
  };
  const plan = {
    skipped: false,
    messages: [{ text: "我比较喜欢下雨。你呢？", delayBeforeMs: 999 }]
  };

  assert.deepEqual(removeEarlyStageFollowUp(plan, relationship), plan);
});
