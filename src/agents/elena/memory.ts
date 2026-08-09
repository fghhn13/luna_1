import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import {
  createInitialRelationship,
  setOverallFavorability,
  recordNormalInteraction,
  type RelationshipMood,
  type RelationshipState
} from "./relationship.js";
import type { ElenaMessage } from "./types.js";
import {
  USER_PROFILE_CATEGORIES,
  type StoredUserProfileItem,
  type UserProfileUpdate
} from "./user-profile.js";
import {
  EVENT_MEMORY_TYPES,
  isSafeLongTermMemoryContent,
  retrieveRelevantEvents,
  type EventMemoryUpdate,
  type StoredEventMemory
} from "./event-memory.js";

type MemorySession = {
  messages: ElenaMessage[];
  updatedAt: number;
  relationship: RelationshipState;
  profile: StoredUserProfileItem[];
  summary: string;
  events: StoredEventMemory[];
};

type PersistedMemory = {
  version: 1 | 2 | 3 | 4;
  sessions: Record<string, {
    messages: ElenaMessage[];
    updatedAt: string;
    relationship?: RelationshipState;
    profile?: StoredUserProfileItem[];
    summary?: string;
    events?: StoredEventMemory[];
  }>;
};

export type AppendInteractionResult = {
  evictedMessages: ElenaMessage[];
};

export type ElenaMemoryOptions = {
  maxMessages?: number;
  storageFile?: string;
  ttlMs?: number;
  now?: () => number;
};

function isStoredMessage(value: unknown): value is ElenaMessage {
  if (!value || typeof value !== "object") return false;
  const message = value as Partial<ElenaMessage>;
  return (message.role === "user" || message.role === "assistant") &&
    typeof message.content === "string";
}

const RELATIONSHIP_MOODS = new Set<RelationshipMood>([
  "neutral", "relaxed", "annoyed", "guarded", "hurt"
]);

function isRelationshipState(value: unknown): value is RelationshipState {
  if (!value || typeof value !== "object") return false;
  const state = value as Partial<RelationshipState>;
  const scores = [state.familiarity, state.trust, state.safety, state.closeness, state.vigilance];
  return scores.every((score) => typeof score === "number" && score >= 0 && score <= 100) &&
    typeof state.firstMetAt === "string" &&
    typeof state.lastInteractionAt === "string" &&
    typeof state.totalInteractions === "number" &&
    typeof state.meaningfulInteractions === "number" &&
    typeof state.currentMoodTowardUser === "string" &&
    RELATIONSHIP_MOODS.has(state.currentMoodTowardUser as RelationshipMood);
}

const PROFILE_CATEGORY_SET = new Set<string>(USER_PROFILE_CATEGORIES);
const EVENT_TYPE_SET = new Set<string>(EVENT_MEMORY_TYPES);

function isStoredProfileItem(value: unknown): value is StoredUserProfileItem {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<StoredUserProfileItem>;
  return typeof item.content === "string" &&
    typeof item.category === "string" && PROFILE_CATEGORY_SET.has(item.category) &&
    typeof item.confidence === "number" && item.confidence >= 0.5 && item.confidence <= 0.95 &&
    typeof item.inferred === "boolean" &&
    typeof item.createdAt === "string" &&
    typeof item.updatedAt === "string";
}

function isStoredEventMemory(value: unknown): value is StoredEventMemory {
  if (!value || typeof value !== "object") return false;
  const event = value as Partial<StoredEventMemory>;
  return typeof event.id === "string" &&
    typeof event.content === "string" && event.content.length > 0 &&
    typeof event.type === "string" && EVENT_TYPE_SET.has(event.type) &&
    Array.isArray(event.keywords) && event.keywords.every((keyword) => typeof keyword === "string") &&
    typeof event.importance === "number" && event.importance >= 0.5 && event.importance <= 1 &&
    typeof event.confidence === "number" && event.confidence >= 0.6 && event.confidence <= 0.95 &&
    typeof event.createdAt === "string" && Number.isFinite(Date.parse(event.createdAt)) &&
    typeof event.updatedAt === "string" && Number.isFinite(Date.parse(event.updatedAt)) &&
    typeof event.expiresAt === "string" && Number.isFinite(Date.parse(event.expiresAt));
}

export class ElenaMemory {
  private readonly sessions = new Map<string, MemorySession>();
  readonly maxMessages: number;
  private readonly storageFile?: string;
  private readonly ttlMs: number;
  private readonly now: () => number;

  constructor(options: ElenaMemoryOptions = {}) {
    this.maxMessages = options.maxMessages ?? 12;
    this.storageFile = options.storageFile || undefined;
    this.ttlMs = options.ttlMs ?? 30 * 24 * 60 * 60 * 1000;
    this.now = options.now ?? Date.now;

    if (!Number.isInteger(this.maxMessages) || this.maxMessages < 2) {
      throw new Error("Elena maxMessages must be an integer greater than or equal to 2");
    }
    if (!Number.isFinite(this.ttlMs) || this.ttlMs <= 0) {
      throw new Error("Elena ttlMs must be greater than zero");
    }
    this.load();
  }

  get(sessionId: string): ElenaMessage[] {
    const session = this.sessions.get(sessionId);
    if (!session) return [];
    if (this.isExpired(session)) {
      this.sessions.delete(sessionId);
      this.persist();
      return [];
    }
    return [...session.messages];
  }

  getRelationship(sessionId: string): RelationshipState {
    const session = this.sessions.get(sessionId);
    if (!session || this.isExpired(session)) {
      if (session) {
        this.sessions.delete(sessionId);
        this.persist();
      }
      return createInitialRelationship(this.now());
    }
    return { ...session.relationship };
  }

  setFavorability(sessionId: string, value: number): RelationshipState {
    const relationship = setOverallFavorability(
      this.getRelationship(sessionId),
      value,
      this.now()
    );
    const previous = this.sessions.get(sessionId);
    this.sessions.set(sessionId, {
      messages: previous?.messages ?? [],
      updatedAt: this.now(),
      relationship,
      profile: previous?.profile ?? [],
      summary: previous?.summary ?? "",
      events: previous?.events ?? []
    });
    this.persist();
    return { ...relationship };
  }

  getProfile(sessionId: string): StoredUserProfileItem[] {
    const session = this.sessions.get(sessionId);
    if (!session || this.isExpired(session)) return [];
    return session.profile.map((item) => ({ ...item }));
  }

  getSummary(sessionId: string): string {
    const session = this.sessions.get(sessionId);
    if (!session || this.isExpired(session)) return "";
    return session.summary;
  }

  getEvents(sessionId: string): StoredEventMemory[] {
    const session = this.sessions.get(sessionId);
    if (!session || this.isExpired(session)) return [];
    const active = session.events.filter((event) => Date.parse(event.expiresAt) > this.now());
    if (active.length !== session.events.length) {
      session.events = active;
      this.persist();
    }
    return active.map((event) => ({ ...event, keywords: [...event.keywords] }));
  }

  recallEvents(sessionId: string, query: string, limit = 4): StoredEventMemory[] {
    return retrieveRelevantEvents(this.getEvents(sessionId), query, this.now(), limit);
  }

  applyProfileUpdates(sessionId: string, updates: UserProfileUpdate[]): void {
    if (updates.length === 0) return;
    const session = this.ensureSession(sessionId);
    const timestamp = new Date(this.now()).toISOString();
    for (const update of updates.slice(0, 2)) {
      const normalized = update.content.toLocaleLowerCase("zh-CN").replace(/\s+/g, "");
      const existing = session.profile.find((item) =>
        item.category === update.category &&
        item.content.toLocaleLowerCase("zh-CN").replace(/\s+/g, "") === normalized
      );
      if (existing) {
        existing.confidence = Math.max(existing.confidence, update.confidence);
        existing.inferred = existing.inferred && update.inferred;
        existing.updatedAt = timestamp;
      } else {
        session.profile.push({ ...update, createdAt: timestamp, updatedAt: timestamp });
      }
    }
    session.profile = session.profile.slice(-20);
    session.updatedAt = this.now();
    this.persist();
  }

  clearProfile(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (!session || session.profile.length === 0) return;
    session.profile = [];
    session.updatedAt = this.now();
    this.persist();
  }

  replaceProfileItem(
    sessionId: string,
    index: number,
    update: UserProfileUpdate
  ): boolean {
    const session = this.sessions.get(sessionId);
    const existing = session?.profile[index];
    if (!session || !existing) return false;
    session.profile[index] = {
      ...update,
      createdAt: existing.createdAt,
      updatedAt: new Date(this.now()).toISOString()
    };
    session.updatedAt = this.now();
    this.persist();
    return true;
  }

  removeProfileItem(sessionId: string, index: number): StoredUserProfileItem | undefined {
    const session = this.sessions.get(sessionId);
    if (!session || index < 0 || index >= session.profile.length) return undefined;
    const [removed] = session.profile.splice(index, 1);
    session.updatedAt = this.now();
    this.persist();
    return removed ? { ...removed } : undefined;
  }

  applyEventUpdates(sessionId: string, updates: EventMemoryUpdate[]): void {
    const session = this.sessions.get(sessionId);
    if (!session || updates.length === 0) return;
    const timestamp = new Date(this.now()).toISOString();
    for (const update of updates.slice(0, 3)) {
      const normalized = update.content.toLocaleLowerCase("zh-CN").replace(/\s+/gu, "");
      const existing = session.events.find((event) =>
        event.content.toLocaleLowerCase("zh-CN").replace(/\s+/gu, "") === normalized
      );
      const expiresAt = new Date(this.now() + update.expiresInDays * 24 * 60 * 60 * 1000).toISOString();
      if (existing) {
        existing.keywords = [...new Set([...existing.keywords, ...update.keywords])].slice(0, 5);
        existing.importance = Math.max(existing.importance, update.importance);
        existing.confidence = Math.max(existing.confidence, update.confidence);
        existing.updatedAt = timestamp;
        existing.expiresAt = expiresAt;
      } else {
        const { expiresInDays: _expiresInDays, ...stored } = update;
        session.events.push({
          ...stored,
          id: randomUUID(),
          createdAt: timestamp,
          updatedAt: timestamp,
          expiresAt
        });
      }
    }
    session.events = session.events
      .filter((event) => Date.parse(event.expiresAt) > this.now())
      .slice(-30);
    this.persist();
  }

  updateRollingSummary(
    sessionId: string,
    proposedSummary: string | undefined,
    evictedMessages: ElenaMessage[]
  ): void {
    const session = this.sessions.get(sessionId);
    if (!session || evictedMessages.length === 0) return;
    if (proposedSummary) {
      session.summary = proposedSummary;
    } else {
      const fallback = evictedMessages
        .filter((message): message is ElenaMessage & { content: string } =>
          typeof message.content === "string" && isSafeLongTermMemoryContent(message.content)
        )
        .map((message) => `${message.role === "user" ? "用户" : "Elena"}：${message.content}`)
        .join("；");
      if (!fallback) return;
      session.summary = Array.from([session.summary, fallback].filter(Boolean).join("；"))
        .slice(-600)
        .join("");
    }
    this.persist();
  }

  clearLongTermConversationMemory(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    session.summary = "";
    session.events = [];
    this.persist();
  }

  appendTurn(sessionId: string, userText: string, reply: string): void {
    this.appendInteraction(sessionId, userText, reply);
  }

  appendInteraction(sessionId: string, userText: string, reply?: string): AppendInteractionResult {
    const history = this.get(sessionId);
    const relationship = this.getRelationship(sessionId);
    const next: ElenaMessage[] = [
      ...history,
      { role: "user", content: userText },
      ...(reply ? [{ role: "assistant" as const, content: reply }] : [])
    ];
    const evictedMessages = next.slice(0, Math.max(0, next.length - this.maxMessages));
    const previous = this.sessions.get(sessionId);
    this.sessions.set(sessionId, {
      messages: next.slice(-this.maxMessages),
      updatedAt: this.now(),
      relationship: recordNormalInteraction(relationship, this.now()),
      profile: previous?.profile ?? [],
      summary: previous?.summary ?? "",
      events: previous?.events ?? []
    });
    this.persist();
    return { evictedMessages };
  }

  clear(sessionId: string): void {
    if (this.sessions.delete(sessionId)) this.persist();
  }

  private isExpired(session: MemorySession): boolean {
    return this.now() - session.updatedAt >= this.ttlMs;
  }

  private ensureSession(sessionId: string): MemorySession {
    const existing = this.sessions.get(sessionId);
    if (existing && !this.isExpired(existing)) return existing;
    const created: MemorySession = {
      messages: [],
      updatedAt: this.now(),
      relationship: createInitialRelationship(this.now()),
      profile: [],
      summary: "",
      events: []
    };
    this.sessions.set(sessionId, created);
    return created;
  }

  private load(): void {
    if (!this.storageFile) return;
    let raw: string;
    try {
      raw = readFileSync(this.storageFile, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
      throw error;
    }

    const parsed = JSON.parse(raw) as Partial<PersistedMemory>;
    if ((parsed.version !== 1 && parsed.version !== 2 && parsed.version !== 3 && parsed.version !== 4) || !parsed.sessions || typeof parsed.sessions !== "object") {
      throw new Error(`Unsupported or invalid Elena memory file: ${this.storageFile}`);
    }

    for (const [sessionId, value] of Object.entries(parsed.sessions)) {
      if (!value || !Array.isArray(value.messages) || !value.messages.every(isStoredMessage)) continue;
      const updatedAt = Date.parse(value.updatedAt);
      if (!Number.isFinite(updatedAt)) continue;
      const session: MemorySession = {
        messages: value.messages.slice(-this.maxMessages),
        updatedAt,
        relationship: isRelationshipState(value.relationship)
          ? value.relationship
          : {
              ...createInitialRelationship(updatedAt),
              totalInteractions: Math.floor(value.messages.length / 2),
              familiarity: Math.min(100, 5 + Math.floor(value.messages.length / 2)),
              lastInteractionAt: new Date(updatedAt).toISOString()
            },
        profile: Array.isArray(value.profile)
          ? value.profile.filter(isStoredProfileItem).slice(-20)
          : [],
        summary: typeof value.summary === "string"
          ? Array.from(value.summary.trim()).slice(0, 600).join("")
          : "",
        events: Array.isArray(value.events)
          ? value.events.filter(isStoredEventMemory)
            .filter((event) => Date.parse(event.expiresAt) > this.now())
            .slice(-30)
          : []
      };
      if (!this.isExpired(session)) this.sessions.set(sessionId, session);
    }
  }

  private persist(): void {
    if (!this.storageFile) return;
    const sessions: PersistedMemory["sessions"] = {};
    for (const [sessionId, session] of this.sessions) {
      if (this.isExpired(session)) continue;
      sessions[sessionId] = {
        messages: session.messages,
        updatedAt: new Date(session.updatedAt).toISOString(),
        relationship: session.relationship,
        profile: session.profile,
        summary: session.summary,
        events: session.events.filter((event) => Date.parse(event.expiresAt) > this.now())
      };
    }
    const payload: PersistedMemory = { version: 4, sessions };
    mkdirSync(dirname(this.storageFile), { recursive: true });
    const temporaryFile = `${this.storageFile}.tmp`;
    writeFileSync(temporaryFile, JSON.stringify(payload, null, 2), "utf8");
    renameSync(temporaryFile, this.storageFile);
  }
}
