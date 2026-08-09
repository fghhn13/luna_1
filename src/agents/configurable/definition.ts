import { readFileSync } from "node:fs";
import { z } from "zod";

const nonEmptyLines = z.array(z.string().trim().min(1)).default([]);

const agentDefinitionSchema = z.object({
  version: z.literal(1),
  id: z.string().regex(/^[a-z0-9][a-z0-9_-]{1,63}$/u),
  displayName: z.string().trim().min(1).max(40),
  persona: z.object({
    identity: z.string().trim().min(1),
    background: nonEmptyLines,
    traits: nonEmptyLines,
    values: nonEmptyLines,
    speakingStyle: nonEmptyLines,
    boundaries: nonEmptyLines
  }),
  decisions: z.object({
    allowSilence: z.boolean().default(true),
    silenceSituations: nonEmptyLines,
    mustReplySituations: nonEmptyLines,
    forbiddenPhrases: nonEmptyLines,
    trailingPhrasesToRemove: nonEmptyLines,
    maxMessages: z.number().int().min(1).max(6).default(6),
    maxCharactersPerMessage: z.number().int().min(5).max(100).default(30),
    typingDelay: z.object({
      baseMs: z.number().int().min(0).max(10_000).default(350),
      perCharacterMs: z.number().int().min(0).max(1_000).default(90),
      maxMs: z.number().int().min(0).max(30_000).default(3200)
    }),
    fallbackReply: z.string().trim().min(1).max(120).default("刚才没处理好。")
  }),
  model: z.object({
    temperature: z.number().min(0).max(2).default(0.5),
    maxOutputTokens: z.number().int().min(64).max(8192).default(1000)
  }),
  memory: z.object({
    maxMessages: z.number().int().min(2).max(100).default(12),
    ttlDays: z.number().positive().max(3650).default(30)
  }),
  relationship: z.object({
    initialFavorability: z.number().min(0).max(100).default(10),
    gainPerInteraction: z.number().min(0).max(10).default(0.5),
    stages: z.array(z.object({
      id: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,31}$/u),
      label: z.string().trim().min(1).max(20),
      minFavorability: z.number().min(0).max(100),
      instruction: z.string().trim().min(1)
    })).min(1)
  }),
  intercepts: z.array(z.object({
    id: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,31}$/u),
    matchAny: z.array(z.string().trim().min(1)).min(1),
    reply: z.string().trim().min(1).max(120)
  })).default([]),
  context: z.object({
    timezone: z.string().trim().min(1).default("Asia/Shanghai"),
    includeCurrentTime: z.boolean().default(true)
  })
}).superRefine((definition, context) => {
  const stageIds = new Set<string>();
  const thresholds = new Set<number>();
  for (const stage of definition.relationship.stages) {
    if (stageIds.has(stage.id)) {
      context.addIssue({ code: "custom", message: `duplicate relationship stage id: ${stage.id}` });
    }
    if (thresholds.has(stage.minFavorability)) {
      context.addIssue({ code: "custom", message: `duplicate relationship threshold: ${stage.minFavorability}` });
    }
    stageIds.add(stage.id);
    thresholds.add(stage.minFavorability);
  }
  if (!thresholds.has(0)) {
    context.addIssue({ code: "custom", message: "relationship stages must include minFavorability 0" });
  }
  if (definition.decisions.typingDelay.maxMs < definition.decisions.typingDelay.baseMs) {
    context.addIssue({ code: "custom", message: "typingDelay.maxMs must be >= baseMs" });
  }
  try {
    new Intl.DateTimeFormat("zh-CN", { timeZone: definition.context.timezone }).format(new Date());
  } catch {
    context.addIssue({ code: "custom", message: `invalid timezone: ${definition.context.timezone}` });
  }
});

export type ConfigurableAgentDefinition = z.infer<typeof agentDefinitionSchema>;
export type RelationshipStageDefinition = ConfigurableAgentDefinition["relationship"]["stages"][number];

export function parseAgentDefinition(value: unknown): ConfigurableAgentDefinition {
  const parsed = agentDefinitionSchema.parse(value);
  return {
    ...parsed,
    relationship: {
      ...parsed.relationship,
      stages: [...parsed.relationship.stages]
        .sort((left, right) => left.minFavorability - right.minFavorability)
    }
  };
}

export function loadAgentDefinition(file: string): ConfigurableAgentDefinition {
  let raw: string;
  try {
    raw = readFileSync(file, "utf8");
  } catch (error) {
    throw new Error(`Unable to read configurable agent definition: ${file}`, { cause: error });
  }
  try {
    return parseAgentDefinition(JSON.parse(raw) as unknown);
  } catch (error) {
    throw new Error(`Invalid configurable agent definition: ${file}`, { cause: error });
  }
}

export function getRelationshipStage(
  definition: ConfigurableAgentDefinition,
  favorability: number
): RelationshipStageDefinition {
  const stages = definition.relationship.stages;
  let selected = stages[0] as RelationshipStageDefinition;
  for (const stage of stages) {
    if (favorability < stage.minFavorability) break;
    selected = stage;
  }
  return selected;
}
