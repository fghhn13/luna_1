import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { ConfigurableAgentMemory } from "../src/agents/configurable/memory.js";

test("configurable memory persists bounded history and relationship progress", () => {
  const directory = mkdtempSync(join(tmpdir(), "configurable-memory-"));
  const storageFile = join(directory, "memory.json");
  try {
    const options = {
      definitionId: "test-agent",
      initialFavorability: 10,
      gainPerInteraction: 2,
      maxMessages: 2,
      ttlMs: 100_000,
      storageFile
    };
    const memory = new ConfigurableAgentMemory(options);
    memory.appendInteraction("private:1", "q1", "a1");
    memory.appendInteraction("private:1", "q2", "a2");

    assert.deepEqual(memory.getMessages("private:1"), [
      { role: "user", content: "q2" },
      { role: "assistant", content: "a2" }
    ]);
    assert.deepEqual(memory.getRelationship("private:1"), {
      favorability: 14,
      interactionCount: 2
    });
    assert.deepEqual(
      new ConfigurableAgentMemory(options).getRelationship("private:1"),
      { favorability: 14, interactionCount: 2 }
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("configurable memory isolates and clears sessions", () => {
  const memory = new ConfigurableAgentMemory({
    definitionId: "test-agent",
    initialFavorability: 5,
    gainPerInteraction: 1,
    maxMessages: 4,
    ttlMs: 100_000
  });
  memory.appendInteraction("a", "a", "reply");
  memory.appendInteraction("b", "b", "reply");
  memory.clear("a");
  assert.deepEqual(memory.getMessages("a"), []);
  assert.equal(memory.getMessages("b").length, 2);
});
