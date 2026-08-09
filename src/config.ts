import { z } from "zod";

const envSchema = z.object({
  ONEBOT_HOST: z.string().default("0.0.0.0"),
  ONEBOT_PORT: z.coerce.number().int().min(1).max(65535).default(16700),
  ONEBOT_PATH: z.string().startsWith("/").default("/onebot/v11/ws"),
  ONEBOT_ACCESS_TOKEN: z.string().min(16),
  ALLOWED_USER_IDS: z.string().default(""),
  ALLOWED_GROUP_IDS: z.string().default(""),
  REQUIRE_GROUP_MENTION: z.enum(["true", "false"]).default("true"),
  AGENT_ADAPTER: z.enum(["mock", "nana3", "http", "chiwu", "elena", "configurable"]).default("mock"),
  AGENT_HTTP_URL: z.string().url().default("http://127.0.0.1:8787/chat"),
  AGENT_HTTP_BEARER_TOKEN: z.string().default(""),
  AGENT_TIMEOUT_MS: z.coerce.number().int().positive().default(60_000),
  AGENT_COMMAND_USER_IDS: z.string().default(""),
  OPENAI_BASE_URL: z.union([z.string().url(), z.literal("")]).default(""),
  OPENAI_API_KEY: z.string().default(""),
  OPENAI_MODEL: z.string().default(""),
  NANA3_LLM: z.enum(["openai_compat", "gemini"]).default("openai_compat"),
  NANA3_OPENAI_BASE_URL: z.string().url().default("https://api.openai.com/v1"),
  NANA3_OPENAI_API_KEY: z.string().default(""),
  NANA3_OPENAI_MODEL: z.string().default("gpt-4o-mini"),
  NANA3_GEMINI_BASE_URL: z.string().url().default("https://generativelanguage.googleapis.com/v1beta"),
  NANA3_GEMINI_API_KEY: z.string().default(""),
  NANA3_GEMINI_MODEL: z.string().default("gemini-2.5-flash-lite"),
  CHIWU_MEMORY_FILE: z.string().default("data/chiwu/memory.json"),
  CHIWU_MEMORY_MAX_MESSAGES: z.coerce.number().int().min(2).default(12),
  CHIWU_MEMORY_TTL_DAYS: z.coerce.number().positive().default(30),
  CHIWU_COMMAND_USER_IDS: z.string().default(""),
  ELENA_MEMORY_FILE: z.string().default("data/elena/memory.json"),
  ELENA_MEMORY_MAX_MESSAGES: z.coerce.number().int().min(2).default(12),
  ELENA_MEMORY_TTL_DAYS: z.coerce.number().positive().default(30),
  CONFIGURABLE_AGENT_FILE: z.string().default("configs/agents/example.json"),
  CONFIGURABLE_MEMORY_FILE: z.string().default("data/configurable/memory.json"),
  CHIWU_BATCH_IDLE_MS: z.coerce.number().int().min(0).default(1800),
  CHIWU_BATCH_MAX_WAIT_MS: z.coerce.number().int().positive().default(6000),
  CHIWU_BATCH_MAX_MESSAGES: z.coerce.number().int().positive().default(8),
  CHIWU_BATCH_MAX_CHARACTERS: z.coerce.number().int().positive().default(500),
  VISION_ENABLED: z.enum(["true", "false"]).default("true"),
  VISION_MAX_IMAGES: z.coerce.number().int().min(0).max(8).default(3),
  VISION_FETCH_BASE64: z.enum(["true", "false"]).default("true"),
  VISION_FETCH_TIMEOUT_MS: z.coerce.number().int().positive().default(15_000),
  LOG_LEVEL: z.string().default("info")
});

function idSet(value: string): Set<string> {
  return new Set(value.split(",").map((id) => id.trim()).filter(Boolean));
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  const parsed = envSchema.parse(env);
  const allowedUserIds = idSet(parsed.ALLOWED_USER_IDS);
  const configuredCommandUserIds = idSet(
    parsed.AGENT_COMMAND_USER_IDS || parsed.CHIWU_COMMAND_USER_IDS
  );
  return {
    ...parsed,
    allowedUserIds,
    allowedGroupIds: idSet(parsed.ALLOWED_GROUP_IDS),
    openAIBaseUrl: parsed.OPENAI_BASE_URL || parsed.NANA3_OPENAI_BASE_URL,
    openAIApiKey: parsed.OPENAI_API_KEY || parsed.NANA3_OPENAI_API_KEY,
    openAIModel: parsed.OPENAI_MODEL || parsed.NANA3_OPENAI_MODEL,
    commandUserIds: configuredCommandUserIds.size > 0
      ? configuredCommandUserIds
      : allowedUserIds.size === 1
        ? new Set(allowedUserIds)
        : new Set<string>(),
    requireGroupMention: parsed.REQUIRE_GROUP_MENTION === "true",
    visionEnabled: parsed.VISION_ENABLED === "true",
    visionFetchBase64: parsed.VISION_FETCH_BASE64 === "true"
  };
}

export type Config = ReturnType<typeof loadConfig>;
