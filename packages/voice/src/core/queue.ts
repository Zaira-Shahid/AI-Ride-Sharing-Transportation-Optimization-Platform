import type { SpeechOutput } from './output';

// The speech queue (module A6b): things to say, one at a time. Plain TypeScript with an injected
// clock and timers, so ordering, repeats, staleness and a stuck engine are all unit tested.

export type SpeechPriority = 'normal' | 'urgent';

export interface SpeechItem {
  text: string;
  /** The same key is not spoken twice in a row inside the queue, or again within DEDUPE_MS. */
  key?: string;
  /** Urgent items go ahead of ordinary ones and cut off an ordinary one being spoken. */
  priority?: SpeechPriority;
  /** How long the item may wait before it is too old to be worth saying. */
  maxAgeMs?: number;
}

export interface Clock {
  now(): number;
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export const DEFAULT_MAX_AGE_MS = 60_000;
export const DEDUPE_MS = 30_000;
/** If the engine never says it has finished, move on after this long. */
export const UTTERANCE_TIMEOUT_MS = 20_000;

interface Waiting extends SpeechItem {
  queuedAt: number;
}

const systemClock: Clock = {
  now: () => Date.now(),
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export class SpeechQueue {
  private waiting: Waiting[] = [];
  private speaking: { token: number; timer: unknown; urgent: boolean; key?: string } | null = null;
  private recent = new Map<string, number>();
  private token = 0;

  constructor(
    private readonly output: SpeechOutput,
    private readonly getRate: () => number,
    private readonly clock: Clock = systemClock,
  ) {}

  /** Adds something to say. Returns false when it was dropped as a repeat. */
  enqueue(item: SpeechItem): boolean {
    const now = this.clock.now();
    if (item.key !== undefined) {
      const last = this.recent.get(item.key);
      const queued = this.waiting.some((w) => w.key === item.key);
      const current = this.speaking?.key === item.key;
      if (queued || current || (last !== undefined && now - last < DEDUPE_MS)) return false;
    }
    const entry: Waiting = { ...item, queuedAt: now };
    if (item.priority === 'urgent') {
      const lastUrgent = this.waiting.reduce(
        (at, w, index) => (w.priority === 'urgent' ? index + 1 : at),
        0,
      );
      this.waiting.splice(lastUrgent, 0, entry);
      // One urgent message never cuts off another: two new matches at once are both heard.
      if (this.speaking && !this.speaking.urgent) this.cut();
    } else {
      this.waiting.push(entry);
    }
    this.next();
    return true;
  }

  /** Drops everything waiting and stops what is being spoken. */
  clear(): void {
    this.waiting = [];
    if (this.speaking) this.cut();
  }

  /** How many items are waiting (not counting the one being spoken). */
  get pending(): number {
    return this.waiting.length;
  }

  get isSpeaking(): boolean {
    return this.speaking !== null;
  }

  private cut(): void {
    const current = this.speaking;
    if (!current) return;
    this.clock.clearTimeout(current.timer);
    this.speaking = null;
    this.token += 1;
    this.output.stop();
  }

  private next(): void {
    if (this.speaking) return;
    for (;;) {
      const item = this.waiting.shift();
      if (!item) return;
      const now = this.clock.now();
      if (now - item.queuedAt > (item.maxAgeMs ?? DEFAULT_MAX_AGE_MS)) continue;
      this.say(item, now);
      return;
    }
  }

  private say(item: Waiting, now: number): void {
    this.token += 1;
    const token = this.token;
    if (item.key !== undefined) this.recent.set(item.key, now);
    const finish = () => {
      if (this.speaking?.token !== token) return;
      this.clock.clearTimeout(this.speaking.timer);
      this.speaking = null;
      this.next();
    };
    const timer = this.clock.setTimeout(finish, UTTERANCE_TIMEOUT_MS);
    this.speaking = {
      token,
      timer,
      urgent: item.priority === 'urgent',
      ...(item.key !== undefined ? { key: item.key } : {}),
    };
    this.output.speak(item.text, { rate: this.getRate() }, finish);
  }
}
