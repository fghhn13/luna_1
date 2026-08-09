import type { Config } from "../../config.js";
import type { ElenaClient, ElenaMessage } from "./types.js";

export class ElenaApiError extends Error {
  constructor(
    message: string,
    readonly status?: number
  ) {
    super(message);
    this.name = "ElenaApiError";
  }
}

export type ElenaRequestMetric = {
  durationMs: number;
  model: string;
  ok: boolean;
  status?: number;
};

function hasImages(messages: ElenaMessage[]): boolean {
  return messages.some((message) =>
    Array.isArray(message.content) &&
    message.content.some((part) => part.type === "image_url")
  );
}

export class ElenaOpenAIClient implements ElenaClient {
  constructor(
    private readonly config: Config,
    private readonly onMetric: (metric: ElenaRequestMetric) => void = () => undefined
  ) {
    if (!config.NANA3_OPENAI_API_KEY) {
      throw new Error("NANA3_OPENAI_API_KEY is required when AGENT_ADAPTER=elena");
    }
  }

  async complete(messages: ElenaMessage[]): Promise<string> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.AGENT_TIMEOUT_MS);
    const startedAt = performance.now();
    let status: number | undefined;
    let ok = false;

    try {
      const baseUrl = this.config.NANA3_OPENAI_BASE_URL.replace(/\/$/, "");
      const response = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${this.config.NANA3_OPENAI_API_KEY}`
        },
        body: JSON.stringify({
          model: this.config.NANA3_OPENAI_MODEL,
          messages,
          temperature: 0.5,
          max_tokens: hasImages(messages) ? 1200 : 1000
        }),
        signal: controller.signal
      });
      status = response.status;

      if (!response.ok) {
        const body = await response.text();
        throw new ElenaApiError(
          `Elena API returned HTTP ${response.status}: ${body.slice(0, 200)}`,
          response.status
        );
      }

      const data = (await response.json()) as {
        choices?: Array<{ message?: { content?: unknown } }>;
      };
      const content = data.choices?.[0]?.message?.content;
      if (typeof content !== "string" || !content.trim()) {
        throw new ElenaApiError("Elena API returned an empty reply", response.status);
      }
      ok = true;
      return content.trim();
    } finally {
      clearTimeout(timeout);
      this.onMetric({
        durationMs: Math.round(performance.now() - startedAt),
        model: this.config.NANA3_OPENAI_MODEL,
        ok,
        ...(status === undefined ? {} : { status })
      });
    }
  }
}
