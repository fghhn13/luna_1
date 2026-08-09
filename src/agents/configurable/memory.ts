import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export type ConfigurableMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type ConfigurableRelationshipState = {
  favorability: number;
  interactionCount: number;
};

type StoredSession = ConfigurableRelationshipState & {
  messages: ConfigurableMessage[];
  updatedAt: number;
};

type PersistedMemory = {
  version: 1;
  definitionId: string;
  sessions: Record<string, {
    messages: ConfigurableMessage[];
    favorability: number;
    interactionCount: number;
    updatedAt: string;
  }>;
};

export type ConfigurableMemoryOptions = {
  definitionId: string;
  initialFavorability: number;
  gainPerInteraction: number;
  maxMessages: number;
  ttlMs: number;
  storageFile?: string;
  now?: () => number;
};

function isMessage(value: unknown): value is ConfigurableMessage {
  if (!value || typeof value !== "object") return false;
  const message = value as Partial<ConfigurableMessage>;
  return (message.role === "user" || message.role === "assistant") &&
    typeof message.content === "string";
}

function clamp(value: number): number {
  return Math.max(0, Math.min(100, value));
}

export class ConfigurableAgentMemory {
  private readonly sessions = new Map<string, StoredSession>();
  private readonly now: () => number;

  constructor(private readonly options: ConfigurableMemoryOptions) {
    if (options.maxMessages < 2 || !Number.isInteger(options.maxMessages)) {
      throw new Error("configurable memory maxMessages must be an integer >= 2");
    }
    this.now = options.now ?? Date.now;
    this.load();
  }

  getMessages(sessionId: string): ConfigurableMessage[] {
    return this.getActiveSession(sessionId)?.messages.map((message) => ({ ...message })) ?? [];
  }

  getRelationship(sessionId: string): ConfigurableRelationshipState {
    const session = this.getActiveSession(sessionId);
    return session
      ? { favorability: session.favorability, interactionCount: session.interactionCount }
      : { favorability: this.options.initialFavorability, interactionCount: 0 };
  }

  appendInteraction(sessionId: string, userText: string, assistantText?: string): void {
    const previous = this.getActiveSession(sessionId);
    const messages: ConfigurableMessage[] = [
      ...(previous?.messages ?? []),
      { role: "user", content: userText },
      ...(assistantText ? [{ role: "assistant" as const, content: assistantText }] : [])
    ];
    this.sessions.set(sessionId, {
      messages: messages.slice(-this.options.maxMessages),
      favorability: clamp(
        (previous?.favorability ?? this.options.initialFavorability) +
        this.options.gainPerInteraction
      ),
      interactionCount: (previous?.interactionCount ?? 0) + 1,
      updatedAt: this.now()
    });
    this.persist();
  }

  clear(sessionId: string): void {
    if (this.sessions.delete(sessionId)) this.persist();
  }

  private getActiveSession(sessionId: string): StoredSession | undefined {
    const session = this.sessions.get(sessionId);
    if (!session) return undefined;
    if (this.now() - session.updatedAt < this.options.ttlMs) return session;
    this.sessions.delete(sessionId);
    this.persist();
    return undefined;
  }

  private load(): void {
    if (!this.options.storageFile) return;
    let raw: string;
    try {
      raw = readFileSync(this.options.storageFile, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
      throw error;
    }
    const parsed = JSON.parse(raw) as Partial<PersistedMemory>;
    if (parsed.version !== 1 || parsed.definitionId !== this.options.definitionId ||
      !parsed.sessions || typeof parsed.sessions !== "object") {
      throw new Error(`Unsupported configurable agent memory: ${this.options.storageFile}`);
    }
    for (const [sessionId, value] of Object.entries(parsed.sessions)) {
      if (!value || !Array.isArray(value.messages) || !value.messages.every(isMessage)) continue;
      const updatedAt = Date.parse(value.updatedAt);
      if (!Number.isFinite(updatedAt) || this.now() - updatedAt >= this.options.ttlMs) continue;
      if (typeof value.favorability !== "number" || value.favorability < 0 || value.favorability > 100) continue;
      if (!Number.isInteger(value.interactionCount) || value.interactionCount < 0) continue;
      this.sessions.set(sessionId, {
        messages: value.messages.slice(-this.options.maxMessages),
        favorability: value.favorability,
        interactionCount: value.interactionCount,
        updatedAt
      });
    }
  }

  private persist(): void {
    if (!this.options.storageFile) return;
    const sessions: PersistedMemory["sessions"] = {};
    for (const [sessionId, session] of this.sessions) {
      if (this.now() - session.updatedAt >= this.options.ttlMs) continue;
      sessions[sessionId] = {
        messages: session.messages,
        favorability: session.favorability,
        interactionCount: session.interactionCount,
        updatedAt: new Date(session.updatedAt).toISOString()
      };
    }
    const payload: PersistedMemory = {
      version: 1,
      definitionId: this.options.definitionId,
      sessions
    };
    mkdirSync(dirname(this.options.storageFile), { recursive: true });
    const temporaryFile = `${this.options.storageFile}.tmp`;
    writeFileSync(temporaryFile, JSON.stringify(payload, null, 2), "utf8");
    renameSync(temporaryFile, this.options.storageFile);
  }
}
