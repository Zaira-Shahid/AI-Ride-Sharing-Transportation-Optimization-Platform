import { describe, expect, it } from 'vitest';
import {
  followRides,
  noticeAnnouncement,
  rideStatusAnnouncement,
  type RideBook,
} from './announcements';
import {
  CAPTION_LOG_SIZE,
  CAPTION_VISIBLE_MS,
  addCaption,
  visibleCaption,
  type Caption,
} from './captions';
import { chooseOutput, mustTellScreenReader, type SpeakOptions, type SpeechOutput } from './output';
import {
  DEDUPE_MS,
  DEFAULT_MAX_AGE_MS,
  SpeechQueue,
  UTTERANCE_TIMEOUT_MS,
  type Clock,
} from './queue';
import {
  DEFAULT_VOICE_SETTINGS,
  mayAutoSpeak,
  parseVoiceSettings,
  serializeVoiceSettings,
  speechRate,
} from './settings';

class FakeClock implements Clock {
  time = 1_000_000;
  private timers: { id: number; at: number; run: () => void }[] = [];
  private nextId = 1;
  now() {
    return this.time;
  }
  setTimeout(callback: () => void, ms: number) {
    const id = this.nextId++;
    this.timers.push({ id, at: this.time + ms, run: callback });
    return id;
  }
  clearTimeout(handle: unknown) {
    this.timers = this.timers.filter((t) => t.id !== handle);
  }
  advance(ms: number) {
    this.time += ms;
    for (const due of this.timers.filter((t) => t.at <= this.time)) {
      this.timers = this.timers.filter((t) => t.id !== due.id);
      due.run();
    }
  }
}

class FakeOutput implements SpeechOutput {
  available = true;
  spoken: { text: string; rate: number }[] = [];
  stops = 0;
  private done: ((spoken: boolean) => void) | null = null;
  readonly callbacks: ((spoken: boolean) => void)[] = [];
  speak(text: string, options: SpeakOptions, done: (spoken: boolean) => void) {
    this.spoken.push({ text, rate: options.rate });
    this.done = done;
    this.callbacks.push(done);
  }
  stop() {
    this.stops += 1;
  }
  finish() {
    const done = this.done;
    this.done = null;
    done?.(true);
  }
  get texts() {
    return this.spoken.map((s) => s.text);
  }
}

function setup(rate = 1) {
  const clock = new FakeClock();
  const output = new FakeOutput();
  const queue = new SpeechQueue(output, () => rate, clock);
  return { clock, output, queue };
}

describe('voice settings', () => {
  it('start with spoken updates off', () => {
    expect(DEFAULT_VOICE_SETTINGS.speakUpdates).toBe(false);
    expect(mayAutoSpeak(DEFAULT_VOICE_SETTINGS)).toBe(false);
    expect(parseVoiceSettings(null)).toEqual(DEFAULT_VOICE_SETTINGS);
  });

  it('round-trip, and damaged values fall back field by field', () => {
    const chosen = { voiceOn: true, speakUpdates: true, speed: 'fast' as const };
    expect(parseVoiceSettings(serializeVoiceSettings(chosen))).toEqual(chosen);
    expect(parseVoiceSettings('{not json')).toEqual(DEFAULT_VOICE_SETTINGS);
    expect(parseVoiceSettings('42')).toEqual(DEFAULT_VOICE_SETTINGS);
    expect(parseVoiceSettings('{"speakUpdates":"yes","speed":"warp","voiceOn":false}')).toEqual({
      voiceOn: false,
      speakUpdates: false,
      speed: 'normal',
    });
  });

  it('only speak on their own when the master switch AND spoken updates are on', () => {
    expect(mayAutoSpeak({ voiceOn: true, speakUpdates: true, speed: 'normal' })).toBe(true);
    expect(mayAutoSpeak({ voiceOn: false, speakUpdates: true, speed: 'normal' })).toBe(false);
  });

  it('map speeds to a slower, normal and faster rate', () => {
    expect(speechRate('slow')).toBeLessThan(speechRate('normal'));
    expect(speechRate('fast')).toBeGreaterThan(speechRate('normal'));
  });
});

describe('captions', () => {
  it('keep only the newest ten, newest first', () => {
    let log: Caption[] = [];
    for (let i = 1; i <= CAPTION_LOG_SIZE + 3; i += 1)
      log = addCaption(log, { id: i, text: `m${i}`, at: i });
    expect(log).toHaveLength(CAPTION_LOG_SIZE);
    expect(log[0]?.text).toBe(`m${CAPTION_LOG_SIZE + 3}`);
  });

  it('clear themselves from the bar after a while', () => {
    const c: Caption = { id: 1, text: 'hi', at: 1000 };
    expect(visibleCaption(c, 1000 + CAPTION_VISIBLE_MS - 1)).toBe(c);
    expect(visibleCaption(c, 1000 + CAPTION_VISIBLE_MS)).toBeNull();
    expect(visibleCaption(null, 5)).toBeNull();
  });
});

describe('chooseOutput', () => {
  it('leaves a screen reader user to the screen reader', () => {
    expect(chooseOutput({ screenReaderOn: true, speechAvailable: true })).toBe('screen-reader');
    expect(chooseOutput({ screenReaderOn: false, speechAvailable: true })).toBe('speech');
    expect(chooseOutput({ screenReaderOn: false, speechAvailable: false })).toBe('none');
  });
});

describe('mustTellScreenReader', () => {
  it('pushes to the screen reader only on iOS, which has no live regions', () => {
    expect(mustTellScreenReader('ios', 'screen-reader')).toBe(true);
    expect(mustTellScreenReader('android', 'screen-reader')).toBe(false);
    expect(mustTellScreenReader('web', 'screen-reader')).toBe(false);
    expect(mustTellScreenReader('ios', 'speech')).toBe(false);
  });
});

describe('speech queue', () => {
  it('speaks one at a time, in order, at the chosen rate', () => {
    const { output, queue } = setup(1.25);
    queue.enqueue({ text: 'one' });
    queue.enqueue({ text: 'two' });
    expect(output.texts).toEqual(['one']);
    expect(output.spoken[0]?.rate).toBe(1.25);
    output.finish();
    expect(output.texts).toEqual(['one', 'two']);
  });

  it('does not repeat the same key while queued, while speaking, or within the repeat window', () => {
    const { clock, output, queue } = setup();
    expect(queue.enqueue({ text: 'a', key: 'k' })).toBe(true);
    expect(queue.enqueue({ text: 'a again', key: 'k' })).toBe(false);
    output.finish();
    expect(queue.enqueue({ text: 'a later', key: 'k' })).toBe(false);
    clock.advance(DEDUPE_MS + 1);
    expect(queue.enqueue({ text: 'a much later', key: 'k' })).toBe(true);
    expect(output.texts).toEqual(['a', 'a much later']);
  });

  it('drops a message that waited too long', () => {
    const { clock, output, queue } = setup();
    queue.enqueue({ text: 'first' });
    queue.enqueue({ text: 'stale' });
    queue.enqueue({ text: 'fresh', maxAgeMs: DEFAULT_MAX_AGE_MS * 10 });
    clock.advance(DEFAULT_MAX_AGE_MS + 1);
    output.finish();
    expect(output.texts).toEqual(['first', 'fresh']);
  });

  it('lets an urgent message cut in and speak next, ahead of the waiting ones', () => {
    const { output, queue } = setup();
    queue.enqueue({ text: 'long one' });
    queue.enqueue({ text: 'waiting' });
    queue.enqueue({ text: 'urgent', priority: 'urgent' });
    expect(output.stops).toBe(1);
    expect(output.texts).toEqual(['long one', 'urgent']);
    output.finish();
    expect(output.texts).toEqual(['long one', 'urgent', 'waiting']);
  });

  it('never lets one urgent message cut off another, and keeps them in order', () => {
    const { output, queue } = setup();
    queue.enqueue({ text: 'x' });
    queue.enqueue({ text: 'u1', priority: 'urgent' });
    queue.enqueue({ text: 'u2', priority: 'urgent' });
    expect(output.stops).toBe(1);
    expect(output.texts).toEqual(['x', 'u1']);
    output.finish();
    expect(output.texts).toEqual(['x', 'u1', 'u2']);
  });

  it('moves on when the engine never says it has finished', () => {
    const { clock, output, queue } = setup();
    queue.enqueue({ text: 'stuck' });
    queue.enqueue({ text: 'next' });
    clock.advance(UTTERANCE_TIMEOUT_MS + 1);
    expect(output.texts).toEqual(['stuck', 'next']);
  });

  it('ignores a late finish from an utterance that was already cut off', () => {
    const { output, queue } = setup();
    queue.enqueue({ text: 'old' });
    queue.enqueue({ text: 'urgent', priority: 'urgent' });
    output.callbacks[0]?.(false); // the cut-off one reports in late; it must not end "urgent"
    expect(queue.isSpeaking).toBe(true);
    expect(output.texts).toEqual(['old', 'urgent']);
  });

  it('clear stops speech and empties the queue', () => {
    const { output, queue } = setup();
    queue.enqueue({ text: 'a' });
    queue.enqueue({ text: 'b' });
    queue.clear();
    expect(output.stops).toBe(1);
    expect(queue.pending).toBe(0);
    expect(queue.isSpeaking).toBe(false);
  });
});

describe('ride announcements', () => {
  const ride = (status: string, driverName: string | null = null) => ({ status, driverName });
  const listed = (status: string, driverName: string | null = null, id = 't1') => ({
    id,
    status,
    driverName,
  });

  /** Feeds a ride through the statuses in turn and returns everything said. */
  function story(...statuses: string[]) {
    let book: RideBook | null = null;
    const said: string[] = [];
    for (const status of statuses) {
      const step = followRides(book, [listed(status, 'Sana')]);
      book = step.book;
      said.push(...step.messages);
    }
    return said;
  }

  it('say nothing for the first reading (the baseline) or when nothing changed', () => {
    expect(followRides(null, [listed('MATCHED', 'Sana')]).messages).toEqual([]);
    expect(story('MATCHED', 'MATCHED')).toEqual([]);
    expect(rideStatusAnnouncement(ride('MATCHED'), ride('MATCHED'))).toBeNull();
  });

  it('say the ride is matched, with the driver first name', () => {
    expect(story('SEARCHING', 'MATCHED')).toEqual(['Your ride is matched. Sana is your driver.']);
  });

  it('say the driver is on the way', () => {
    expect(story('PICKUP_ASSIGNED', 'DRIVER_ARRIVING')).toEqual([
      'Sana is on the way to pick you up.',
    ]);
  });

  it('say a released ride is being searched again, but not a first search', () => {
    expect(story('MATCHED', 'SEARCHING')[0]).toMatch(/new driver/);
    expect(story('REQUESTED', 'SEARCHING')).toEqual([]);
  });

  it('say a cancelled ride was cancelled', () => {
    expect(story('SEARCHING', 'CANCELLED')).toEqual(['Your ride was cancelled.']);
  });

  it('say it again when a released ride is matched again', () => {
    const said = story('SEARCHING', 'MATCHED', 'SEARCHING', 'MATCHED');
    expect(said.filter((text) => text.startsWith('Your ride is matched'))).toHaveLength(2);
  });

  it('say matched once when the pickup is then assigned', () => {
    expect(story('SEARCHING', 'MATCHED', 'PICKUP_ASSIGNED')).toHaveLength(1);
  });

  it('only remember a ride first seen after the baseline, and follow each ride separately', () => {
    const first = followRides(null, [listed('COMPLETED', null, 'old')]);
    const second = followRides(first.book, [
      listed('SEARCHING', null, 'new'),
      listed('COMPLETED', null, 'old'),
    ]);
    expect(second.messages).toEqual([]);
    const third = followRides(second.book, [
      listed('CANCELLED', null, 'new'),
      listed('COMPLETED', null, 'old'),
    ]);
    expect(third.messages).toEqual(['Your ride was cancelled.']);
  });

  it('never carries an address: the only inputs are a status and a first name', () => {
    const statuses = [
      'REQUESTED',
      'SEARCHING',
      'MATCHED',
      'PICKUP_ASSIGNED',
      'DRIVER_ARRIVING',
      'CANCELLED',
      'COMPLETED',
    ];
    for (const from of statuses) {
      for (const to of statuses) {
        const said = rideStatusAnnouncement(ride(from, 'Sana'), ride(to, 'Sana'));
        if (said) expect(said).not.toMatch(/\d|street|road|house|block|sector/i);
      }
    }
  });

  it('uses the notice text as written, keyed by its id', () => {
    expect(noticeAnnouncement({ id: 'n1', message: 'Your driver is delayed.' })).toEqual({
      text: 'Your driver is delayed.',
      key: 'notice-n1',
    });
  });
});
