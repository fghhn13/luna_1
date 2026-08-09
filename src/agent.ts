import type { Config } from "./config.js";
import type { AgentAdapter, AgentRequest } from "./types.js";
import { ChiwuAgent } from "./agents/chiwu/chiwu-agent.js";
import { ChiwuOpenAIClient } from "./agents/chiwu/openai-client.js";
import { ChiwuMemory } from "./agents/chiwu/memory.js";
import { ElenaAgent } from "./agents/elena/elena-agent.js";
import { ElenaOpenAIClient } from "./agents/elena/openai-client.js";
import { ElenaMemory } from "./agents/elena/memory.js";
import { ConfigurableAgent } from "./agents/configurable/configurable-agent.js";
import { loadAgentDefinition } from "./agents/configurable/definition.js";
import { ConfigurableAgentMemory } from "./agents/configurable/memory.js";
import { ConfigurableOpenAIClient } from "./agents/configurable/openai-client.js";

class MockAgent implements AgentAdapter {
  async reply(request: AgentRequest): Promise<string> {
    return `链路正常。你发送了：${request.text}`;
  }
}

type GeminiContent = {
  role: "user" | "model";
  parts: Array<{ text: string }>;
};

type OpenAIMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

class Nana3Agent implements AgentAdapter {
  private readonly histories = new Map<string, GeminiContent[]>();
  private readonly openAIHistories = new Map<string, OpenAIMessage[]>();

  constructor(private readonly config: Config) {
    if (config.NANA3_LLM === "gemini" && !config.NANA3_GEMINI_API_KEY) {
      throw new Error("NANA3_GEMINI_API_KEY is required when AGENT_ADAPTER=nana3");
    }
    if (config.NANA3_LLM === "openai_compat" && !config.NANA3_OPENAI_API_KEY) {
      throw new Error("NANA3_OPENAI_API_KEY is required when AGENT_ADAPTER=nana3");
    }
  }

  async reply(request: AgentRequest): Promise<string> {
    if (this.config.NANA3_LLM === "openai_compat") {
      return this.replyOpenAI(request);
    }
    return this.replyGemini(request);
  }

  private async replyOpenAI(request: AgentRequest): Promise<string> {
    const history = this.openAIHistories.get(request.sessionId) ?? [];
    const messages: OpenAIMessage[] = [
      { role: "system", content: "你是一个通过 QQ 与用户交谈的简洁、友善的中文助手。直接回答问题，不要声称执行了并未执行的外部操作。" },
      ...history,
      { role: "user", content: request.text }
    ];
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.AGENT_TIMEOUT_MS);
    try {
      const url = `${this.config.NANA3_OPENAI_BASE_URL.replace(/\/$/, "")}/chat/completions`;
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${this.config.NANA3_OPENAI_API_KEY}`
        },
        body: JSON.stringify({
          model: this.config.NANA3_OPENAI_MODEL,
          messages,
          temperature: 0.4
        }),
        signal: controller.signal
      });
      if (!response.ok) {
        const body = await response.text();
        throw new Error(`OpenAI-compatible API returned HTTP ${response.status}: ${body.slice(0, 300)}`);
      }
      const data = (await response.json()) as {
        choices?: Array<{ message?: { content?: unknown } }>;
      };
      const content = data.choices?.[0]?.message?.content;
      const reply = typeof content === "string" ? content.trim() : "";
      if (!reply) throw new Error("OpenAI-compatible API returned an empty response");
      const nextHistory: OpenAIMessage[] = [
        ...history,
        { role: "user", content: request.text },
        { role: "assistant", content: reply }
      ];
      this.openAIHistories.set(request.sessionId, nextHistory.slice(-12));
      return reply;
    } finally {
      clearTimeout(timeout);
    }
  }

  private async replyGemini(request: AgentRequest): Promise<string> {
    const history = this.histories.get(request.sessionId) ?? [];
    const contents: GeminiContent[] = [
      ...history,
      { role: "user", parts: [{ text: request.text }] }
    ];
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.AGENT_TIMEOUT_MS);
    try {
      const baseUrl = this.config.NANA3_GEMINI_BASE_URL.replace(/\/$/, "");
      const model = encodeURIComponent(this.config.NANA3_GEMINI_MODEL);
      const url = `${baseUrl}/models/${model}:generateContent?key=${encodeURIComponent(this.config.NANA3_GEMINI_API_KEY)}`;
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: "你是一个通过 QQ 与用户交谈的简洁、友善的中文助手。直接回答问题，不要声称执行了并未执行的外部操作。" }]
          },
          contents,
          generationConfig: { temperature: 0.4, maxOutputTokens: 1024 }
        }),
        signal: controller.signal
      });
      if (!response.ok) {
        const body = await response.text();
        throw new Error(`Gemini API returned HTTP ${response.status}: ${body.slice(0, 300)}`);
      }
      const data = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: unknown }> } }>;
      };
      const reply = data.candidates?.[0]?.content?.parts
        ?.map((part) => typeof part.text === "string" ? part.text : "")
        .join("")
        .trim();
      if (!reply) throw new Error("Gemini API returned an empty response");

      const nextHistory: GeminiContent[] = [
        ...contents,
        { role: "model", parts: [{ text: reply }] }
      ];
      this.histories.set(request.sessionId, nextHistory.slice(-12));
      return reply;
    } finally {
      clearTimeout(timeout);
    }
  }
}

class HttpAgent implements AgentAdapter {
  constructor(private readonly config: Config) {}

  async reply(request: AgentRequest): Promise<string> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.AGENT_TIMEOUT_MS);
    try {
      const response = await fetch(this.config.AGENT_HTTP_URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(this.config.AGENT_HTTP_BEARER_TOKEN
            ? { authorization: `Bearer ${this.config.AGENT_HTTP_BEARER_TOKEN}` }
            : {})
        },
        body: JSON.stringify(request),
        signal: controller.signal
      });
      if (!response.ok) throw new Error(`agent returned HTTP ${response.status}`);
      const body = (await response.json()) as { reply?: unknown };
      if (typeof body.reply !== "string" || !body.reply.trim()) {
        throw new Error("agent response must contain a non-empty string field: reply");
      }
      return body.reply;
    } finally {
      clearTimeout(timeout);
    }
  }
}

type AgentLogger = {
  info(bindings: Record<string, unknown>, message: string): void;
};

export function createAgent(config: Config, logger?: AgentLogger): AgentAdapter {
  if (config.AGENT_ADAPTER === "configurable") {
    const definition = loadAgentDefinition(config.CONFIGURABLE_AGENT_FILE);
    const client = new ConfigurableOpenAIClient(config, definition, (metric) => {
      logger?.info(metric, "Configurable agent API request completed");
    });
    const memory = new ConfigurableAgentMemory({
      definitionId: definition.id,
      initialFavorability: definition.relationship.initialFavorability,
      gainPerInteraction: definition.relationship.gainPerInteraction,
      maxMessages: definition.memory.maxMessages,
      ttlMs: definition.memory.ttlDays * 24 * 60 * 60 * 1000,
      storageFile: config.CONFIGURABLE_MEMORY_FILE
    });
    return new ConfigurableAgent(definition, client, memory, config.commandUserIds);
  }
  if (config.AGENT_ADAPTER === "chiwu") {
    const client = new ChiwuOpenAIClient(config, (metric) => {
      logger?.info(metric, "Chiwu API request completed");
    });
    const memory = new ChiwuMemory({
      maxMessages: config.CHIWU_MEMORY_MAX_MESSAGES,
      storageFile: config.CHIWU_MEMORY_FILE,
      ttlMs: config.CHIWU_MEMORY_TTL_DAYS * 24 * 60 * 60 * 1000
    });
    return new ChiwuAgent(
      client,
      memory,
      config.NANA3_OPENAI_MODEL,
      config.commandUserIds
    );
  }
  if (config.AGENT_ADAPTER === "elena") {
    const client = new ElenaOpenAIClient(config, (metric) => {
      logger?.info(metric, "Elena API request completed");
    });
    const memory = new ElenaMemory({
      maxMessages: config.ELENA_MEMORY_MAX_MESSAGES,
      storageFile: config.ELENA_MEMORY_FILE,
      ttlMs: config.ELENA_MEMORY_TTL_DAYS * 24 * 60 * 60 * 1000
    });
    return new ElenaAgent(
      client,
      memory,
      config.NANA3_OPENAI_MODEL,
      config.commandUserIds
    );
  }
  if (config.AGENT_ADAPTER === "nana3") return new Nana3Agent(config);
  if (config.AGENT_ADAPTER === "http") return new HttpAgent(config);
  return new MockAgent();
}
