import assert from "node:assert/strict";
import test from "node:test";
import {
  asksAboutChiwuSensitivePersonalTopic,
  asksAboutHighRiskIdentityTopic,
  getSensitivePersonalTopicReply,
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

test("known relationship may discuss general personal history but not identifying details", () => {
  const known = { ...createInitialRelationship(Date.now()), familiarity: 25 };
  assert.equal(shouldBlockSensitivePersonalTopic("你的妈妈是怎样的人？", known), false);
  assert.equal(shouldBlockSensitivePersonalTopic("你小时候开心吗？", known), false);
  assert.equal(shouldBlockSensitivePersonalTopic("你的真名是什么？", known), true);
  assert.equal(getSensitivePersonalTopicReply("你的真名是什么？", known), "具体身份信息不说。");
});

test("trusted relationships keep identity boundaries with a less hostile refusal", () => {
  const trusted = {
    ...createInitialRelationship(Date.now()),
    familiarity: 55,
    trust: 60,
    safety: 60,
    closeness: 40,
    vigilance: 25
  };
  assert.equal(shouldBlockSensitivePersonalTopic("聊聊你的家庭吧", trusted), false);
  assert.equal(asksAboutHighRiskIdentityTopic("你住在哪？"), true);
  assert.equal(
    getSensitivePersonalTopicReply("你住在哪？", trusted),
    "这个还是不告诉你，别的可以聊。"
  );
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
