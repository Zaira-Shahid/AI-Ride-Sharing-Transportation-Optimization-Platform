import { useCurrentTripRequest, useAuth } from '@ridemesh/firebase/react';
import { noticeAnnouncement, rideStatusAnnouncement, type RideSummary } from '@ridemesh/voice';
import { useEffect, useRef } from 'react';
import { useNotices } from '../NoticesProvider';
import { announce } from './announce';

/** A notice older than this when it arrives is history, not news. */
const NOTICE_FRESH_MS = 60_000;

/**
 * Says what happens to the person's own ride as it happens (module A6b). The first reading after the
 * app opens is only the starting point, so opening the app mid-ride says nothing about the past.
 * Draws nothing.
 */
export function RideAnnouncer() {
  const trip = useCurrentTripRequest();
  const previous = useRef<RideSummary | null>(null);

  useEffect(() => {
    if (trip.status === 'loading' || trip.status === 'error') return;
    const current: RideSummary | null =
      trip.status === 'ready'
        ? { status: trip.trip.status, driverName: trip.trip.driver?.name ?? null }
        : null;
    const said = rideStatusAnnouncement(previous.current, current);
    previous.current = current;
    if (said) announce(said.text, said.key);
  }, [trip]);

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
