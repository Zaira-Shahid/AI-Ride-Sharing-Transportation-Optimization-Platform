import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAuth } from '@ridemesh/firebase/react';
import {
  CAPTION_VISIBLE_MS,
  DEFAULT_VOICE_SETTINGS,
  ExpoSpeechOutput,
  SpeechQueue,
  TEST_VOICE_TEXT,
  addCaption,
  chooseOutput,
  mayAutoSpeak,
  mustTellScreenReader,
  parseVoiceSettings,
  serializeVoiceSettings,
  speechRate,
  visibleCaption,
  voiceSettingsKey,
  type Caption,
  type OutputChoice,
  type VoiceSettings,
} from '@ridemesh/voice';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AccessibilityInfo, Platform } from 'react-native';
import { setAnnouncer } from './announce';

// Spoken output (module A6b): attaches the announcer that module A5b left a seam for. Everything the
// app announces is written as a caption always; it is spoken only when the person has turned spoken
// updates on, voice is on, and no screen reader is already reading the app. Speech is the phone's own
// text-to-speech, free and on the device.

interface VoiceValue {
  settings: VoiceSettings;
  /** Whether the stored choices have been read back yet. */
  loaded: boolean;
  change: (next: Partial<VoiceSettings>) => void;
  /** Who says things aloud on this device right now. */
  output: OutputChoice;
  /** The newest caption still worth showing in the bar, or null. */
  caption: Caption | null;
  dismissCaption: () => void;
  /** The last few messages of this session, newest first. */
  recent: readonly Caption[];
  /** Says a short sample, whatever the spoken-updates switch says (the person asked for it). */
  testVoice: () => void;
}

const VoiceContext = createContext<VoiceValue | null>(null);

export function VoiceProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const uid = user?.uid;
  const [settings, setSettings] = useState<VoiceSettings>(DEFAULT_VOICE_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  const [screenReaderOn, setScreenReaderOn] = useState(false);
  const [recent, setRecent] = useState<readonly Caption[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const nextId = useRef(1);

  const speech = useMemo(() => new ExpoSpeechOutput(), []);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const output = chooseOutput({ screenReaderOn, speechAvailable: speech.available });
  const outputRef = useRef(output);
  outputRef.current = output;
  const queue = useMemo(
    () => new SpeechQueue(speech, () => speechRate(settingsRef.current.speed)),
    [speech],
  );

  useEffect(() => {
    if (!uid) return;
    setLoaded(false);
    AsyncStorage.getItem(voiceSettingsKey(uid))
      .then((stored) => setSettings(parseVoiceSettings(stored)))
      .catch(() => setSettings(DEFAULT_VOICE_SETTINGS))
      .finally(() => setLoaded(true));
  }, [uid]);

  useEffect(() => {
    // A browser cannot tell whether a screen reader is running (React Native for web answers "yes"
    // whatever the truth), so on the web the page's own voice and live regions are used instead.
    if (Platform.OS === 'web') return undefined;
    void AccessibilityInfo.isScreenReaderEnabled()
      .then(setScreenReaderOn)
      .catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener(
      'screenReaderChanged',
      setScreenReaderOn,
    );
    return () => subscription.remove();
  }, []);

  // Attached once: re-attaching clears the announcer's own repeat list, which would repeat messages.
  useEffect(() => {
    setAnnouncer(({ text, key, urgent }) => {
      const at = Date.now();
      setNow(at);
      setRecent((log) => addCaption(log, { id: nextId.current++, text, at }));
      if (mayAutoSpeak(settingsRef.current) && outputRef.current === 'speech') {
        queue.enqueue({
          text,
          ...(key !== undefined ? { key } : {}),
          ...(urgent ? { priority: 'urgent' as const } : {}),
        });
      }
      if (mustTellScreenReader(Platform.OS, outputRef.current)) {
        AccessibilityInfo.announceForAccessibility(text);
      }
    });
    return () => {
      setAnnouncer(null);
      queue.clear();
    };
  }, [queue]);

  // The bar clears itself after a while.
  const latest = recent[0] ?? null;
  useEffect(() => {
    if (!latest) return undefined;
    const timer = setTimeout(() => setNow(Date.now()), CAPTION_VISIBLE_MS + 50);
    return () => clearTimeout(timer);
  }, [latest]);
  const [dismissedId, setDismissedId] = useState(0);
  const caption = latest && latest.id !== dismissedId ? visibleCaption(latest, now) : null;

  const change = useCallback(
    (next: Partial<VoiceSettings>) => {
      const merged = { ...settingsRef.current, ...next };
      settingsRef.current = merged;
      setSettings(merged);
      if (!merged.voiceOn || !merged.speakUpdates) queue.clear();
      if (uid) {
        AsyncStorage.setItem(voiceSettingsKey(uid), serializeVoiceSettings(merged)).catch(
          () => undefined,
        );
      }
    },
    [uid, queue],
  );

  const testVoice = useCallback(() => {
    if (!settingsRef.current.voiceOn || outputRef.current !== 'speech') return;
    queue.enqueue({ text: TEST_VOICE_TEXT, priority: 'urgent' });
  }, [queue]);

  const value = useMemo<VoiceValue>(
    () => ({
      settings,
      loaded,
      change,
      output,
      caption,
      dismissCaption: () => latest && setDismissedId(latest.id),
      recent,
      testVoice,
    }),
    [settings, loaded, change, output, caption, latest, recent, testVoice],
  );
  return <VoiceContext.Provider value={value}>{children}</VoiceContext.Provider>;
}

export function useVoice(): VoiceValue {
  const value = useContext(VoiceContext);
  if (!value) throw new Error('useVoice must be used inside a VoiceProvider.');
  return value;
}
