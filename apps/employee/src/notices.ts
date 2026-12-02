import type { NoticeRow } from '@ridemesh/firebase/employee';

// What the Updates tab says and counts (module A5a, docs/a5-employee-app-design.md). Plain functions
// with no React Native in them, so every rule can be unit tested.

const HEADINGS: Record<string, string> = {
  MATCHED_INTO_SHARED_RIDE: 'Ride matched',
  ROUTE_ADJUSTED_FOR_NEW_PASSENGER: 'Route changed',
  RELEASED_TO_SEARCHING: 'Finding a new driver',
  DRIVER_DELAYED: 'Driver delayed',
  ROUTE_UPDATED_AFTER_DELAY: 'Route updated',
};

/** A short heading for a kind of notice. A kind this version does not know is still shown, as "Update". */
export function noticeHeading(type: string): string {
  return HEADINGS[type] ?? 'Update';
}

/**
 * How many notices the person has not seen. The server does not let a client mark a notice read, so
 * "seen" is a time kept on the device: anything newer than it counts. A notice the server has not
 * stamped yet (no time) is brand new, so it counts too.
 */
export function countUnseen(rows: readonly NoticeRow[], seenUpTo: number): number {
  return rows.filter((row) => wasUnseen(row, seenUpTo)).length;
}

/** Whether one notice is newer than what the person had seen. */
export function wasUnseen(row: NoticeRow, seenUpTo: number): boolean {
  return row.createdAt === null || row.createdAt > seenUpTo;
}

/**
 * How many notices the badge shows. Nothing is counted until both the list and what the person last
 * saw (read back from the device) have arrived, so the badge never flashes a count that is about to
 * drop.
 */
export function unseenToShow(
  rows: readonly NoticeRow[] | null,
  seenUpTo: number,
  seenLoaded: boolean,
): number {
  return rows !== null && seenLoaded ? countUnseen(rows, seenUpTo) : 0;
}

/** The newest notice time, the point the person has seen up to once they have opened the list. */
export function newestTime(rows: readonly NoticeRow[]): number {
  return rows.reduce((newest, row) => Math.max(newest, row.createdAt ?? 0), 0);
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "Just now", "5 minutes ago", "3 hours ago", "Yesterday", or the date. */
export function formatNoticeTime(time: number | null, now: number): string {
  if (time === null) return 'Just now';
  const age = now - time;
  if (age < MINUTE) return 'Just now';
  if (age < HOUR) {
    const minutes = Math.floor(age / MINUTE);
    return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} ago`;
  }
  if (age < DAY) {
    const hours = Math.floor(age / HOUR);
    return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
  }
  if (age < 2 * DAY) return 'Yesterday';
  return new Date(time).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** Where on the device the "seen up to" time is kept, one per person. */
export function seenStorageKey(uid: string): string {
  return `ridemesh-work:notices-seen:${uid}`;
}
