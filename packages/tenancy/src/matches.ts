// What a company driver is told about a ride they have been matched to (module A5b,
// docs/a5-employee-app-design.md). Mirrored in functions/src/driverMatches.ts;
// tests/tenancy-parity.test.ts fails if the two diverge.
//
// The privacy rule: until the driver has accepted the match, they see the rider's first name and an
// approximate area only. The exact pickup address and coordinates are revealed when the driver has
// explicitly accepted, or the decision window has ended and the match stands, or the pickup has
// started (never before). The server decides this and the security rules enforce the same condition.

/** How far the approximate circle reaches, in metres. */
export const APPROXIMATE_RADIUS_METERS = 500;

/** The grid the approximate centre is snapped to, in degrees of latitude (about 555 metres). */
export const APPROXIMATE_GRID_DEGREES = 0.005;

/**
 * - OPEN: the window is running; the driver may accept or decline.
 * - CONFIRMED: the driver accepted (or the company's window is 0, so a match is final at once).
 * - STANDING: the window ended without an answer and the match stands.
 */
export type MatchDecision = 'OPEN' | 'CONFIRMED' | 'STANDING';

/** The exact pickup, present only once the driver may see it. */
export interface MatchPickup {
  address: string;
  latitude: number;
  longitude: number;
}

/** A circle that contains the pickup without saying where in it, present only before the reveal. */
export interface ApproximateArea {
  latitude: number;
  longitude: number;
  radiusMeters: number;
}

/** One ride the signed-in company driver has been matched to and has not yet started. */
export interface MatchRow {
  tripId: string;
  /** The rider's first name only. */
  riderFirstName: string;
  /** The pickup without any house, flat or plot number: street, town and postcode district. */
  area: string;
  decision: MatchDecision;
  /** When the window ends, in ms since 1970; null when it has no end (a match that is final). */
  deadline: number | null;
  /** Whether the exact pickup is included. It is exactly when `decision` is not OPEN. */
  revealed: boolean;
  pickup?: MatchPickup;
  approximate?: ApproximateArea;
}

export interface ListMyMatchesResult {
  matches: MatchRow[];
}
