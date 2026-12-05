import {
  listMyMatches,
  subscribeToMembership,
  type MatchRow,
  type MembershipData,
} from '@ridemesh/firebase/employee';
import { useAuth } from '@ridemesh/firebase/react';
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
import { newMatchAnnouncement, openMatchCount, tripsNeedingRefresh } from './matches';
import { announce } from './voice/announce';

type MembershipState =
  | { status: 'loading' }
  | { status: 'ready'; membership: MembershipData | null }
  | { status: 'error' };

type MatchesState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; rows: MatchRow[] }
  | { status: 'error' };

interface DriveValue {
  membership: MembershipState;
  matches: MatchesState;
  /** The clock, moved on each second while there are matches, so countdowns run. */
  now: number;
  /** How many matches are waiting for an answer: the number on the Drive tab. */
  openCount: number;
  /** Asks the server for the matches again now, for example after accepting or declining. */
  refreshMatches: () => Promise<void>;
  retry: () => void;
}

const DriveContext = createContext<DriveValue | null>(null);

// How often the matches are asked for again while the person is an approved driver. The decision
// window ends by the clock and nothing writes to the ride when it does, so the phone looks again.
const MATCHES_REFRESH_MS = 5_000;

/**
 * What the Drive tab and its badge share: the employee's own membership (live), and, once they are
 * allowed to drive, their matches (from the server, which decides what a driver may see before they
 * accept). A new match is announced once (nothing is spoken until module A6 attaches a voice).
 */
export function DriveProvider({ children }: { children: ReactNode }) {
  const { client } = useAuth();
  const [membership, setMembership] = useState<MembershipState>({ status: 'loading' });
  const [matches, setMatches] = useState<MatchesState>({ status: 'idle' });
  const [now, setNow] = useState(() => Date.now());
  const [attempt, setAttempt] = useState(0);
  const askedAfterWindow = useRef(new Set<string>());

  useEffect(() => {
    setMembership({ status: 'loading' });
    return subscribeToMembership(
      client,
      (data) => setMembership({ status: 'ready', membership: data }),
      () => setMembership({ status: 'error' }),
    );
  }, [client, attempt]);

  const canDrive = membership.status === 'ready' && membership.membership?.canDrive === true;

  const refreshMatches = useCallback(async () => {
    try {
      const { matches: rows } = await listMyMatches(client);
      setMatches({ status: 'ready', rows });
    } catch {
      setMatches((current) => (current.status === 'ready' ? current : { status: 'error' }));
    }
  }, [client]);

  useEffect(() => {
    if (!canDrive) {
      setMatches({ status: 'idle' });
      return undefined;
    }
    setMatches((current) => (current.status === 'ready' ? current : { status: 'loading' }));
    void refreshMatches();
    const timer = setInterval(() => void refreshMatches(), MATCHES_REFRESH_MS);
    return () => clearInterval(timer);
  }, [canDrive, refreshMatches]);

  const rows = matches.status === 'ready' ? matches.rows : null;

  // The countdown: the clock moves each second while there is anything to count down.
  const counting = rows !== null && rows.some((row) => row.decision === 'OPEN');
  useEffect(() => {
    if (!counting) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [counting]);

  // A window that has just ended on this phone: ask the server once, so the pickup arrives at once.
  useEffect(() => {
    if (!rows) return;
    const due = tripsNeedingRefresh(rows, now).filter((id) => !askedAfterWindow.current.has(id));
    if (due.length === 0) return;
    for (const id of due) askedAfterWindow.current.add(id);
    void refreshMatches();
  }, [rows, now, refreshMatches]);

  // Tell the person about a match the first time it is seen.
  useEffect(() => {
    if (!rows) return;
    for (const row of rows) {
      // Keyed by the answer window, not only the ride: the same ride matched to this driver again is
      // a new window and is told again.
      if (row.decision === 'OPEN')
        announce(newMatchAnnouncement(row, Date.now()), `match:${row.tripId}:${row.deadline}`, {
          urgent: true,
        });
    }
  }, [rows]);

  const value = useMemo<DriveValue>(
    () => ({
      membership,
      matches,
      now,
      openCount: rows ? openMatchCount(rows, now) : 0,
      refreshMatches,
      retry: () => setAttempt((count) => count + 1),
    }),
    [membership, matches, now, rows, refreshMatches],
  );
  return <DriveContext.Provider value={value}>{children}</DriveContext.Provider>;
}

export function useDrive(): DriveValue {
  const value = useContext(DriveContext);
  if (!value) throw new Error('useDrive must be used inside a DriveProvider.');
  return value;
}
