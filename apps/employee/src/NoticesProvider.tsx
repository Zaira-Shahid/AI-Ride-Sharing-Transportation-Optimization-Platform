import AsyncStorage from '@react-native-async-storage/async-storage';
import { subscribeToNotices, type NoticeRow } from '@ridemesh/firebase/employee';
import { useAuth } from '@ridemesh/firebase/react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { countUnseen, newestTime, seenStorageKey } from './notices';

type State = { status: 'loading' } | { status: 'ready'; rows: NoticeRow[] } | { status: 'error' };

interface NoticesValue {
  state: State;
  /** How many notices are newer than what the person last saw. */
  unseen: number;
  /** The time the person has seen notices up to, in ms since 1970 (0 for nothing yet). */
  seenUpTo: number;
  /** Whether `seenUpTo` has been read back from the device yet. */
  seenLoaded: boolean;
  /** Records that the person has now seen everything in the list. */
  markSeen: () => void;
  retry: () => void;
}

const NoticesContext = createContext<NoticesValue | null>(null);

/**
 * The person's notices, kept up to date for the whole signed-in app, so the tab's badge and the
 * Updates list read the same data. What counts as "seen" is a time kept on this device (the server
 * does not let a client mark a notice read); if the device cannot store it, everything simply
 * counts as new again next time.
 */
export function NoticesProvider({ children }: { children: ReactNode }) {
  const { client, user } = useAuth();
  const uid = user?.uid;
  const [state, setState] = useState<State>({ status: 'loading' });
  const [seenUpTo, setSeenUpTo] = useState(0);
  // Whether what the person last saw has been read back from the device. Until it has, nothing is
  // counted as new, so the badge never flashes a count that is about to drop.
  const [seenLoaded, setSeenLoaded] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!uid) return undefined;
    setState({ status: 'loading' });
    return subscribeToNotices(
      client,
      uid,
      (rows) => setState({ status: 'ready', rows }),
      () => setState({ status: 'error' }),
    );
  }, [client, uid, attempt]);

  useEffect(() => {
    if (!uid) return;
    setSeenLoaded(false);
    AsyncStorage.getItem(seenStorageKey(uid))
      .then((stored) => {
        const time = Number(stored);
        if (stored !== null && Number.isFinite(time)) setSeenUpTo(time);
      })
      .catch(() => undefined)
      .finally(() => setSeenLoaded(true));
  }, [uid]);

  const rows = state.status === 'ready' ? state.rows : null;
  const markSeen = useCallback(() => {
    if (!uid || !rows || !seenLoaded) return;
    const newest = newestTime(rows);
    if (newest <= seenUpTo) return;
    setSeenUpTo(newest);
    AsyncStorage.setItem(seenStorageKey(uid), String(newest)).catch(() => undefined);
  }, [uid, rows, seenUpTo, seenLoaded]);

  const value = useMemo<NoticesValue>(
    () => ({
      state,
      unseen: rows && seenLoaded ? countUnseen(rows, seenUpTo) : 0,
      seenUpTo,
      seenLoaded,
      markSeen,
      retry: () => setAttempt((count) => count + 1),
    }),
    [state, rows, seenUpTo, seenLoaded, markSeen],
  );
  return <NoticesContext.Provider value={value}>{children}</NoticesContext.Provider>;
}

export function useNotices(): NoticesValue {
  const value = useContext(NoticesContext);
  if (!value) throw new Error('useNotices must be used inside a NoticesProvider.');
  return value;
}
