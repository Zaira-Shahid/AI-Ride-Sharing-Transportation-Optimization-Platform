// The words (module A6b): what is said when a ride changes or a notice arrives. Plain functions.
//
// Privacy rule (docs/a5-employee-app-design.md, "who sees what"): a spoken or captioned message never
// carries an exact address. The input types below do not even have a place for one: a ride is its
// status and the driver's first name, nothing else, so a caller cannot pass an address in by mistake.

export interface RideSummary {
  /** The trip request status as the server wrote it (MATCHED, DRIVER_ARRIVING and so on). */
  status: string;
  /** The matched driver's first name, when there is one. */
  driverName: string | null;
}

export interface Spoken {
  text: string;
  key: string;
}

/**
 * What to say when a ride goes from `previous` to `current`. Returns null when nothing is worth
 * saying, including when nothing changed.
 *
 * Ride messages deliberately have no "say once" key: the same ride can be matched, released and
 * matched again, and each of those is news. They are only produced by a real change of status.
 */
export function rideStatusAnnouncement(previous: RideSummary, current: RideSummary): string | null {
  if (previous.status === current.status) return null;
  switch (current.status) {
    case 'MATCHED':
    case 'PICKUP_ASSIGNED':
      // Matched then "pickup assigned" is one piece of news, said at the first of the two.
      if (previous.status === 'MATCHED' || previous.status === 'PICKUP_ASSIGNED') return null;
      return current.driverName
        ? `Your ride is matched. ${current.driverName} is your driver.`
        : 'Your ride is matched.';
    case 'DRIVER_ARRIVING':
      return current.driverName
        ? `${current.driverName} is on the way to pick you up.`
        : 'Your driver is on the way to pick you up.';
    case 'SEARCHING':
      return ['MATCHED', 'PICKUP_ASSIGNED', 'DRIVER_ARRIVING'].includes(previous.status)
        ? 'Your driver is no longer available. We are finding you a new driver.'
        : null;
    case 'CANCELLED':
      return 'Your ride was cancelled.';
    default:
      return null;
  }
}

export type RideBook = ReadonlyMap<string, RideSummary>;

/**
 * Follows every ride in the person's list, not only the open one: a ride that has just been cancelled
 * is no longer "open", so watching only the open ride could never say it was cancelled. `previous` is
 * null for the first reading after the app starts: that is the baseline and nothing is said about it.
 * A ride seen for the first time later is also only remembered.
 */
export function followRides(
  previous: RideBook | null,
  rides: readonly (RideSummary & { id: string })[],
): { book: RideBook; messages: string[] } {
  const book = new Map<string, RideSummary>(previous ?? []);
  const messages: string[] = [];
  for (const { id, status, driverName } of rides) {
    const before = previous?.get(id);
    const now = { status, driverName };
    book.set(id, now);
    if (!before) continue;
    const said = rideStatusAnnouncement(before, now);
    if (said) messages.push(said);
  }
  return { book, messages };
}

/** A notice from the server (route changed, driver delayed). Its own text is what is said. */
export function noticeAnnouncement(row: { id: string; message: string }): Spoken {
  return { text: row.message, key: `notice-${row.id}` };
}

/** What a person hears when they press "Test voice". */
export const TEST_VOICE_TEXT = 'This is how RideMesh Work will sound.';
