import assert from "node:assert/strict";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";
import { createAgent } from "../src/agent.js";
import { ConfigurableAgent } from "../src/agents/configurable/configurable-agent.js";
import { ElenaAgent } from "../src/agents/elena/elena-agent.js";
import { loadConfig } from "../src/config.js";

test("agent factory creates the config-driven adapter from a definition file", () => {
  const config = loadConfig({
    ONEBOT_ACCESS_TOKEN: "1234567890abcdef",
    AGENT_ADAPTER: "configurable",
    CONFIGURABLE_AGENT_FILE: "configs/agents/example.json",
    CONFIGURABLE_MEMORY_FILE: join(tmpdir(), "unused-configurable-memory.json"),
    OPENAI_API_KEY: "test-key",
    OPENAI_MODEL: "test-model"
  });

  assert.ok(createAgent(config) instanceof ConfigurableAgent);
});

test("agent factory creates the Elena adapter", () => {
  const config = loadConfig({
    ONEBOT_ACCESS_TOKEN: "1234567890abcdef",
    AGENT_ADAPTER: "elena",
    ELENA_MEMORY_FILE: join(tmpdir(), "unused-elena-memory.json"),
    NANA3_OPENAI_API_KEY: "test-key",
    NANA3_OPENAI_MODEL: "test-model"
  });

  assert.ok(createAgent(config) instanceof ElenaAgent);
});
