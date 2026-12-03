import * as Speech from 'expo-speech';
import type { SpeakOptions, SpeechOutput } from '../core/output';

// The phone's own text-to-speech through expo-speech (free, on the device, no network). On the web
// build expo-speech uses the browser's speechSynthesis. English only: British English first, then
// American, so a phone without one still speaks the other.

const LANGUAGES = ['en-GB', 'en-US'] as const;

// `document` exists only in a browser, so this tells the web build from a phone without needing React Native here.
function deviceCanSpeak(): boolean {
  if (typeof document === 'undefined') return true;
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export class ExpoSpeechOutput implements SpeechOutput {
  readonly available: boolean = deviceCanSpeak();

  speak(text: string, options: SpeakOptions, done: (spoken: boolean) => void): void {
    this.attempt(text, options, done, 0);
  }

  private attempt(
    text: string,
    options: SpeakOptions,
    done: (spoken: boolean) => void,
    index: number,
  ) {
    const language = LANGUAGES[index];
    if (language === undefined) {
      done(false);
      return;
    }
    try {
      Speech.speak(text, {
        language,
        rate: options.rate,
        onDone: () => done(true),
        onStopped: () => done(false),
        // A language the engine lacks is an error: try the next English before giving up.
        onError: () => this.attempt(text, options, done, index + 1),
      });
    } catch {
      this.attempt(text, options, done, index + 1);
    }
  }

  stop(): void {
    try {
      void Speech.stop();
    } catch {
      // Nothing was speaking, or the engine is gone: either way it is stopped.
    }
  }
}

/** Used when the device cannot speak: it says nothing, and the captions still carry every message. */
export class SilentOutput implements SpeechOutput {
  readonly available = false;
  speak(_text: string, _options: SpeakOptions, done: (spoken: boolean) => void): void {
    done(false);
  }
  stop(): void {}
}
