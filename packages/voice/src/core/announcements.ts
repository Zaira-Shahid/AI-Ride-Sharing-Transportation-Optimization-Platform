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
 * What to say when the ride goes from `previous` to `current`. `previous` is null for the first
 * reading after the app starts: that is the baseline, so nothing is said about it (opening the app
 * mid-ride must not read out something that happened an hour ago). Returns null when nothing is worth
 * saying, including when nothing changed.
 */
export function rideStatusAnnouncement(
  previous: RideSummary | null,
  current: RideSummary | null,
): Spoken | null {
  if (previous === null || current === null) return null;
  if (previous.status === current.status) return null;
  const who = current.driverName ? `${current.driverName} is your driver.` : '';
  switch (current.status) {
    case 'MATCHED':
    case 'PICKUP_ASSIGNED':
      // A ride that was matched and fell back to searching is announced below; this is the match itself.
      if (previous.status === 'MATCHED' && current.status === 'PICKUP_ASSIGNED') return null;
      return { text: `Your ride is matched. ${who}`.trim(), key: `ride-matched` };
    case 'DRIVER_ARRIVING':
      return {
        text: current.driverName
          ? `${current.driverName} is on the way to pick you up.`
          : 'Your driver is on the way to pick you up.',
        key: 'ride-arriving',
      };
    case 'SEARCHING':
      if (['MATCHED', 'PICKUP_ASSIGNED', 'DRIVER_ARRIVING'].includes(previous.status)) {
        return {
          text: 'Your driver is no longer available. We are finding you a new driver.',
          key: `ride-released-${previous.status}`,
        };
      }
      return null;
    case 'CANCELLED':
      return { text: 'Your ride was cancelled.', key: 'ride-cancelled' };
    default:
      return null;
  }
}

/** A notice from the server (route changed, driver delayed). Its own text is what is said. */
export function noticeAnnouncement(row: { id: string; message: string }): Spoken {
  return { text: row.message, key: `notice-${row.id}` };
}

/** What a person hears when they press "Test voice". */
export const TEST_VOICE_TEXT = 'This is how RideMesh Work will sound.';
