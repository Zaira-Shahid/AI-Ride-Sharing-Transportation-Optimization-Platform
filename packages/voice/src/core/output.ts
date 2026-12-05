// The two small interfaces the rest of the voice code speaks to, so the queue can be tested with a
// fake and the real engine (the phone's own text-to-speech) is one replaceable adapter.

export interface SpeakOptions {
  /** 1 is normal speed. */
  rate: number;
}

export interface SpeechOutput {
  /** Whether this device can speak at all. */
  readonly available: boolean;
  /** Starts speaking. `done` is called once, with false when it could not speak or was cut short. */
  speak(text: string, options: SpeakOptions, done: (spoken: boolean) => void): void;
  /** Stops whatever is being spoken now. */
  stop(): void;
}

/** What says things aloud: a screen reader if one is on, else the phone's voice, else nothing. */
export type OutputChoice = 'screen-reader' | 'speech' | 'none';

/**
 * A person using a screen reader already hears the app; speaking on top of it would talk over it. So
 * with one on, announcements go to the screen reader instead of the voice.
 */
export function chooseOutput(state: {
  screenReaderOn: boolean;
  speechAvailable: boolean;
}): OutputChoice {
  if (state.screenReaderOn) return 'screen-reader';
  return state.speechAvailable ? 'speech' : 'none';
}

/**
 * Whether a message must be pushed to the screen reader by the app. Android and browsers read the
 * caption bar themselves, because it is a live region; iOS has no live regions, so VoiceOver would
 * stay silent unless told. Pushing anywhere else would read every message twice.
 */
export function mustTellScreenReader(platform: string, output: OutputChoice): boolean {
  return platform === 'ios' && output === 'screen-reader';
}
