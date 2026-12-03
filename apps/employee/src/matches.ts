import type { MatchDecision, MatchRow } from '@ridemesh/firebase/employee';

// What a match card says (module A5b), as plain functions so the wording, the countdown and the rule
// about what is shown before and after accepting can all be unit tested.
//
// The rule, set by the product owner: before the driver accepts, the rider's first name and an
// approximate area only. The server (listMyMatches) already leaves the exact pickup out of what it
// sends until it may be shown; this only draws what arrived, and never asks for more.

/** "4:32" for the time left, "0:05" at the end. Whole seconds, rounded up so it never says 0:00 early. */
export function countdownText(deadline: number, now: number): string {
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000));
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
}

/**
 * The decision as the phone sees it right now. The server decides, but the window ends by the clock,
 * so between the deadline passing and the next answer from the server the card already says it stands.
 */
export function effectiveDecision(row: MatchRow, now: number): MatchDecision {
  if (row.decision === 'OPEN' && row.deadline !== null && row.deadline <= now) return 'STANDING';
  return row.decision;
}

export interface MatchCardView {
  tripId: string;
  /** The first line: who, and where in general. */
  title: string;
  decision: MatchDecision;
  /** What the person can do, in words. */
  statusLine: string;
  /** Accept and Decline are offered only while the window is running. */
  canAnswer: boolean;
  /** The exact pickup, only when the server sent it. Null otherwise. */
  pickupAddress: string | null;
  /** True when the window has just ended on this phone but the server has not yet sent the pickup. */
  waitingForPickup: boolean;
}

export function matchCardView(row: MatchRow, now: number): MatchCardView {
  const decision = effectiveDecision(row, now);
  const pickupAddress = row.pickup?.address ?? null;
  let statusLine: string;
  if (decision === 'OPEN') {
    statusLine =
      row.deadline === null
        ? 'Waiting for your answer. If you do nothing, the match stands.'
        : `Answer within ${countdownText(row.deadline, now)}. If you do nothing, the match stands.`;
  } else if (decision === 'CONFIRMED') {
    statusLine = 'You accepted this ride.';
  } else {
    statusLine = 'The time to answer has ended, so the match stands.';
  }
  return {
    tripId: row.tripId,
    title: `${row.riderFirstName}, near ${row.area}`,
    decision,
    statusLine,
    canAnswer: decision === 'OPEN',
    // Never made up from anything but what the server revealed.
    pickupAddress: decision === 'OPEN' ? null : pickupAddress,
    waitingForPickup: decision !== 'OPEN' && pickupAddress === null,
  };
}

/** How many matches are waiting for an answer: the number on the Drive tab. */
export function openMatchCount(rows: readonly MatchRow[], now: number): number {
  return rows.filter((row) => effectiveDecision(row, now) === 'OPEN').length;
}

/** What the phone says (and, from A6, speaks) when a new match arrives. */
export function newMatchAnnouncement(row: MatchRow, now: number): string {
  const where = `${row.riderFirstName} is near ${row.area}.`;
  if (row.decision === 'OPEN' && row.deadline !== null) {
    return `New match. ${where} You have ${countdownText(row.deadline, now)} to accept or decline. If you do nothing, the match stands.`;
  }
  return `New match. ${where}`;
}

/** The trips whose window has ended on this phone while the server still says OPEN: ask the server again. */
export function tripsNeedingRefresh(rows: readonly MatchRow[], now: number): string[] {
  return rows
    .filter((row) => row.decision === 'OPEN' && row.deadline !== null && row.deadline <= now)
    .map((row) => row.tripId);
}
