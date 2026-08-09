import type { Config } from "../../config.js";
import type { ConfigurableAgentDefinition } from "./definition.js";
import type { ConfigurableMessage } from "./memory.js";

export class ConfigurableAgentApiError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = "ConfigurableAgentApiError";
  }
}

export interface ConfigurableAgentClient {
  complete(messages: ConfigurableMessage[]): Promise<string>;
}

export class ConfigurableOpenAIClient implements ConfigurableAgentClient {
  constructor(
    private readonly config: Config,
    private readonly definition: ConfigurableAgentDefinition,
    private readonly onMetric: (metric: Record<string, unknown>) => void = () => undefined
  ) {
    if (!config.openAIApiKey) {
      throw new Error("OPENAI_API_KEY is required when AGENT_ADAPTER=configurable");
    }
  }

  async complete(messages: ConfigurableMessage[]): Promise<string> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.AGENT_TIMEOUT_MS);
    const startedAt = performance.now();
    let status: number | undefined;
    let ok = false;
    try {
      const baseUrl = this.config.openAIBaseUrl.replace(/\/$/u, "");
      const response = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${this.config.openAIApiKey}`
        },
        body: JSON.stringify({
          model: this.config.openAIModel,
          messages,
          temperature: this.definition.model.temperature,
          max_tokens: this.definition.model.maxOutputTokens
        }),
        signal: controller.signal
      });
      status = response.status;
      if (!response.ok) {
        const body = await response.text();
        throw new ConfigurableAgentApiError(
          `Configurable agent API returned HTTP ${response.status}: ${body.slice(0, 200)}`,
          response.status
        );
      }
      const data = (await response.json()) as {
        choices?: Array<{ message?: { content?: unknown } }>;
      };
      const content = data.choices?.[0]?.message?.content;
      if (typeof content !== "string" || !content.trim()) {
        throw new ConfigurableAgentApiError("Configurable agent API returned an empty reply", response.status);
      }
      ok = true;
      return content.trim();
    } finally {
      clearTimeout(timeout);
      this.onMetric({
        agentId: this.definition.id,
        model: this.config.openAIModel,
        durationMs: Math.round(performance.now() - startedAt),
        ok,
        ...(status === undefined ? {} : { status })
      });
    }
  }
}
