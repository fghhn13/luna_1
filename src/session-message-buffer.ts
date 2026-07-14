export type SessionMessageBufferOptions<T> = {
  idleMs: number;
  maxWaitMs: number;
  maxMessages: number;
  maxCharacters: number;
  getText(item: T): string;
  onFlush(sessionId: string, items: T[]): Promise<void>;
};

type BufferState<T> = {
  items: T[];
  characterCount: number;
  idleTimer: NodeJS.Timeout;
  maxTimer: NodeJS.Timeout;
};

export class SessionMessageBuffer<T> {
  private readonly buffers = new Map<string, BufferState<T>>();
  private readonly chains = new Map<string, Promise<void>>();

  constructor(private readonly options: SessionMessageBufferOptions<T>) {
    if (options.idleMs < 0 || options.maxWaitMs < 1) throw new Error("Invalid buffer timing");
    if (options.maxMessages < 1 || options.maxCharacters < 1) throw new Error("Invalid buffer limits");
  }

  add(sessionId: string, item: T, immediate = false): void {
    if (immediate) {
      this.flushNow(sessionId);
      this.enqueue(sessionId, [item]);
      return;
    }

    const textLength = Array.from(this.options.getText(item)).length;
    let state = this.buffers.get(sessionId);
    if (!state) {
      state = {
        items: [],
        characterCount: 0,
        idleTimer: setTimeout(() => this.flushNow(sessionId), this.options.idleMs),
        maxTimer: setTimeout(() => this.flushNow(sessionId), this.options.maxWaitMs)
      };
      this.buffers.set(sessionId, state);
    } else {
      clearTimeout(state.idleTimer);
      state.idleTimer = setTimeout(() => this.flushNow(sessionId), this.options.idleMs);
    }

    state.items.push(item);
    state.characterCount += textLength;
    if (state.items.length >= this.options.maxMessages ||
        state.characterCount >= this.options.maxCharacters) {
      this.flushNow(sessionId);
    }
  }

  flushNow(sessionId: string): void {
    const state = this.buffers.get(sessionId);
    if (!state) return;
    clearTimeout(state.idleTimer);
    clearTimeout(state.maxTimer);
    this.buffers.delete(sessionId);
    if (state.items.length > 0) this.enqueue(sessionId, state.items);
  }

  private enqueue(sessionId: string, items: T[]): void {
    const previous = this.chains.get(sessionId) ?? Promise.resolve();
    const task = previous.then(
      () => this.options.onFlush(sessionId, items),
      () => this.options.onFlush(sessionId, items)
    );
    const tail = task.then(() => undefined, () => undefined);
    this.chains.set(sessionId, tail);
    void tail.finally(() => {
      if (this.chains.get(sessionId) === tail) this.chains.delete(sessionId);
    });
  }
}

export function combineBufferedTexts(texts: string[]): string {
  if (texts.length <= 1) return texts[0]?.trim() ?? "";
  return [
    `用户连续发送了 ${texts.length} 条消息：`,
    ...texts.map((text, index) => `${index + 1}. ${text.trim()}`)
  ].join("\n");
}
