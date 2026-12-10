import { useAuth, useMyTripRequests } from '@ridemesh/firebase/react';
import { followRides, noticeAnnouncement, type RideBook } from '@ridemesh/voice';
import { useEffect, useRef } from 'react';
import { useNotices } from '../NoticesProvider';
import { announce } from './announce';

/** A notice older than this when it arrives is history, not news. */
const NOTICE_FRESH_MS = 60_000;

/**
 * Says what happens to the person's own rides as it happens (module A6b). It follows the list of
 * rides rather than only the open one, so a cancellation is heard too. The first reading after the
 * app opens is only the starting point. Draws nothing.
 */
export function RideAnnouncer() {
  const trips = useMyTripRequests();
  const { user } = useAuth();
  const book = useRef<RideBook | null>(null);

  useEffect(() => {
    book.current = null;
  }, [user?.uid]);

  useEffect(() => {
    if (trips.status !== 'ready') return;
    const followed = followRides(
      book.current,
      trips.trips.map((trip) => ({
        id: trip.id,
        status: trip.status,
        driverName: trip.driver?.name ?? null,
      })),
    );
    book.current = followed.book;
    for (const message of followed.messages) announce(message);
  }, [trips]);

  return null;
}

/**
 * Says each new notice (driver delayed, route changed) once. Notices already there when the list first
 * arrives are the starting point and are not read out. Draws nothing.
 */
export function NoticeAnnouncer() {
  const { state } = useNotices();
  const { user } = useAuth();
  const known = useRef<Set<string> | null>(null);

  useEffect(() => {
    known.current = null;
  }, [user?.uid]);

  useEffect(() => {
    if (state.status !== 'ready') return;
    if (known.current === null) {
      known.current = new Set(state.rows.map((row) => row.id));
      return;
    }
    const seen = known.current;
    for (const row of [...state.rows].reverse()) {
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      if (row.createdAt !== null && Date.now() - row.createdAt > NOTICE_FRESH_MS) continue;
      const said = noticeAnnouncement(row);
      announce(said.text, said.key);
    }
  }, [state]);

  return null;
}
