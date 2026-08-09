import assert from "node:assert/strict";
import test from "node:test";
import {
  getRelationshipStage,
  loadAgentDefinition,
} from "../src/agents/configurable/definition.js";
import { createTestDefinition } from "./helpers/configurable-definition.js";

test("configurable definition validates and sorts relationship stages", () => {
  const definition = createTestDefinition();
  assert.deepEqual(definition.relationship.stages.map((stage) => stage.id), ["stranger", "known"]);
  assert.equal(getRelationshipStage(definition, 19).id, "stranger");
  assert.equal(getRelationshipStage(definition, 20).id, "known");
});

test("configurable definition requires a relationship stage starting at zero", () => {
  assert.throws(() => createTestDefinition({
    relationship: {
      initialFavorability: 10,
      gainPerInteraction: 1,
      stages: [{ id: "known", label: "认识", minFavorability: 20, instruction: "测试" }]
    }
  }), /minFavorability 0/u);
});

test("example configurable agent definition loads from disk", () => {
  const definition = loadAgentDefinition("configs/agents/example.json");
  assert.equal(definition.id, "example");
  assert.equal(definition.relationship.stages[0]?.minFavorability, 0);
});

test("configurable definition rejects invalid timezones and typing delay caps", () => {
  assert.throws(() => createTestDefinition({
    context: { timezone: "Not/A-Timezone", includeCurrentTime: true }
  }), /invalid timezone/u);
  assert.throws(() => createTestDefinition({
    decisions: {
      allowSilence: true,
      silenceSituations: [],
      mustReplySituations: [],
      forbiddenPhrases: [],
      trailingPhrasesToRemove: [],
      maxMessages: 2,
      maxCharactersPerMessage: 10,
      typingDelay: { baseMs: 100, perCharacterMs: 1, maxMs: 50 },
      fallbackReply: "失败"
    }
  }), /maxMs must be >= baseMs/u);
});
