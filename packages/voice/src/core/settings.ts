// What the person chose about voice (module A6b). Plain data and plain functions, so the defaults and
// the reading of a stored value are unit tested. The rule from the product owner: spoken updates are
// OFF until the person turns them on; captions (the written copy of anything said) are always on.

export type SpeakingSpeed = 'slow' | 'normal' | 'fast';

export interface VoiceSettings {
  /** The master switch. Off means nothing is ever spoken, whatever else is on. */
  voiceOn: boolean;
  /** Whether ride and notice updates are spoken on their own. Off by default. */
  speakUpdates: boolean;
  speed: SpeakingSpeed;
}

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  voiceOn: true,
  speakUpdates: false,
  speed: 'normal',
};

const SPEEDS: readonly SpeakingSpeed[] = ['slow', 'normal', 'fast'];

/** The rate expo-speech and the browser take (1 is normal). */
export function speechRate(speed: SpeakingSpeed): number {
  return speed === 'slow' ? 0.75 : speed === 'fast' ? 1.25 : 1;
}

/**
 * Reads what was stored. Anything missing, damaged or of the wrong kind falls back to the default for
 * that one field, so a bad value can never turn spoken updates on.
 */
export function parseVoiceSettings(raw: string | null): VoiceSettings {
  if (raw === null) return { ...DEFAULT_VOICE_SETTINGS };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ...DEFAULT_VOICE_SETTINGS };
  }
  if (typeof data !== 'object' || data === null) return { ...DEFAULT_VOICE_SETTINGS };
  const { voiceOn, speakUpdates, speed } = data as Record<string, unknown>;
  return {
    voiceOn: typeof voiceOn === 'boolean' ? voiceOn : DEFAULT_VOICE_SETTINGS.voiceOn,
    speakUpdates:
      typeof speakUpdates === 'boolean' ? speakUpdates : DEFAULT_VOICE_SETTINGS.speakUpdates,
    speed: SPEEDS.includes(speed as SpeakingSpeed)
      ? (speed as SpeakingSpeed)
      : DEFAULT_VOICE_SETTINGS.speed,
  };
}

export function serializeVoiceSettings(settings: VoiceSettings): string {
  return JSON.stringify(settings);
}

/** The storage key, per person, so two people on one phone keep their own choices. */
export function voiceSettingsKey(uid: string): string {
  return `ridemesh-work.voice.${uid}`;
}

/** Whether anything may be spoken on its own right now. */
export function mayAutoSpeak(settings: VoiceSettings): boolean {
  return settings.voiceOn && settings.speakUpdates;
}
