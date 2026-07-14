import assert from "node:assert/strict";
import test from "node:test";
import { buildChiwuSystemPrompt } from "../src/agents/chiwu/prompt.js";
import {
  createInitialRelationship,
  getRelationshipStage,
  recordNormalInteraction
} from "../src/agents/chiwu/relationship.js";

test("Chiwu prompt contains the core persona, boundaries, and Shanghai time", () => {
  const relationship = createInitialRelationship(Date.parse("2026-07-13T15:47:00.000Z"));
  const prompt = buildChiwuSystemPrompt(
    relationship,
    new Date("2026-07-13T15:47:00.000Z")
  );

  assert.match(prompt, /十九岁/);
  assert.match(prompt, /广东/);
  assert.match(prompt, /女频网络小说/);
  assert.match(prompt, /为你好/);
  assert.match(prompt, /陌生人/);
  assert.match(prompt, /2026-07-13 23:47/);
  assert.match(prompt, /深夜/);
});

test("Chiwu relationship starts guarded but grows familiarity slowly", () => {
  const now = Date.parse("2026-07-13T00:00:00.000Z");
  const initial = createInitialRelationship(now);
  assert.deepEqual(
    {
      familiarity: initial.familiarity,
      trust: initial.trust,
      safety: initial.safety,
      closeness: initial.closeness,
      vigilance: initial.vigilance
    },
    { familiarity: 5, trust: 20, safety: 35, closeness: 0, vigilance: 75 }
  );
  assert.equal(getRelationshipStage(initial), "stranger");

  const afterOne = recordNormalInteraction(initial, now + 1000);
  assert.equal(afterOne.familiarity, 6);
  assert.equal(afterOne.trust, 20);
  assert.equal(afterOne.totalInteractions, 1);
});
