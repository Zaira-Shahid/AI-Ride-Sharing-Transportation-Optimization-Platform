import { Timestamp, type DocumentSnapshot, type Firestore } from 'firebase-admin/firestore';
import { requireVerifiedDriver, type DriverCaller } from './callers.js';
import { isCompanyRide, tenantOf } from './tenant.js';

// What a company driver may know about a ride they have been matched to (module A5b,
// docs/a5-employee-app-design.md). The privacy rule, set by the product owner:
//
//   Until the driver has accepted, they see the rider's first name and an approximate area only. The
//   exact pickup address and coordinates are revealed when ANY of these is true: the driver explicitly
//   accepted; the decision window ended and the match stands (silence confirms, module A3b); the pickup
//   has started. Never before.
//
// This file holds the rule (placesRevealed), the trimming that makes an address approximate, the
// approximate circle, and listMyMatches, the only way a driver learns about a ride before the reveal.
// firestore.rules enforces the same condition on a direct read of the trip document, so the exact
// places cannot be read around this function. The limits mirror @ridemesh/tenancy; the parity test
// fails if they diverge.

export const APPROXIMATE_RADIUS_METERS = 500;
export const APPROXIMATE_GRID_DEGREES = 0.005;

export type MatchDecision = 'OPEN' | 'CONFIRMED' | 'STANDING';

const AREA_HIDDEN = 'Shown once you accept';
const LIST_LIMIT = 50;

// ---------------------------------------------------------------------------------------------
// The reveal rule

export interface RevealFacts {
  /** The ride's status (PICKUP_ASSIGNED until the driver has started towards the pickup). */
  status: unknown;
  /** The ride's `driverDecision`, or null when it has none (a ride matched before windows existed). */
  decision: { status: unknown; deadlineMs: number | null } | null;
  now: number;
}

/**
 * Where a matched ride stands for the driver:
 * - OPEN: the window is running and the driver has not accepted;
 * - CONFIRMED: the driver accepted, or the window is 0 so the match is final at once;
 * - STANDING: the window ended without an answer, so the match stands.
 * A ride with no decision at all, and a ride whose pickup has started, count as CONFIRMED.
 */
export function matchDecision({ status, decision, now }: RevealFacts): MatchDecision {
  if (status !== 'PICKUP_ASSIGNED') return 'CONFIRMED';
  if (decision === null) return 'CONFIRMED';
  if (decision.status === 'CONFIRMED') return 'CONFIRMED';
  if (decision.deadlineMs !== null && decision.deadlineMs <= now) return 'STANDING';
  return 'OPEN';
}

/** Whether the exact pickup (address and coordinates) may be shown to the driver. */
export function placesRevealed(facts: RevealFacts): boolean {
  return matchDecision(facts) !== 'OPEN';
}

// ---------------------------------------------------------------------------------------------
// The approximate area

// Digits in Latin, Arabic-Indic and Persian/Urdu forms.
const D = '[0-9\\u0660-\\u0669\\u06F0-\\u06F9]';
// The words that name a single dwelling or unit, in English and Urdu.
const DESIGNATOR =
  '(?:house|flat|apartment|apt|plot|unit|suite|shop|office|villa|bungalow|floor|room|h\\s*#|h\\.?\\s*no|' +
  '\\u0645\\u06A9\\u0627\\u0646|\\u06AF\\u06BE\\u0631|\\u067E\\u0644\\u0627\\u0679|\\u0641\\u0644\\u06CC\\u0679|\\u062F\\u06A9\\u0627\\u0646|\\u0645\\u0646\\u0632\\u0644|no\\.?|#)';
const NUMBER_WORD = '(?:\\s*(?:no\\.?|number|#|\\u0646\\u0645\\u0628\\u0631))?';
// A unit code: 12, 3B, 45-B, 12/3, 7-A/2.
const CODE = `[A-Za-z]?${D}+[A-Za-z]?(?:[-/][A-Za-z0-9]+)*`;

/** A part that is only a house, flat or plot number ("House 12", "Flat 3B", "H# 12", "#7"). */
const WHOLE_UNIT = new RegExp(`^${DESIGNATOR}${NUMBER_WORD}[\\s.:#-]*${CODE}$`, 'iu');
/** A part that is only a number ("12", "12A", "12/3"). It must start with a digit: "F-7" is a sector. */
const BARE_NUMBER = new RegExp(`^${D}+[A-Za-z]?(?:[-/][A-Za-z0-9]+)*$`, 'u');
/** A unit at the start of a longer part ("Flat 3B Block C", "House 12 Street 5"). */
const LEADING_UNIT = new RegExp(`^${DESIGNATOR}${NUMBER_WORD}[\\s.:#-]*${CODE}(?=\\s|$)\\s*`, 'iu');
/** A house number at the start of a street ("12 Main Boulevard", "221B Baker Street"; not "5th Avenue"). */
const LEADING_NUMBER = new RegExp(
  `^${D}+[A-Za-z]?(?:[-/]${D}+[A-Za-z]?)?(?=\\s+[\\p{L}])\\s+`,
  'u',
);
/** A full UK postcode: only the district (outward) part is kept. */
const FULL_UK_POSTCODE = /\b([A-Z]{1,2}\d[A-Z\d]?)\s*\d[A-Z]{2}\b/gi;
const SEPARATORS = /[,;\n،؛]+/;

/**
 * The pickup without anything that identifies a single home: every house, flat, plot or unit number
 * is removed, and a full UK postcode is cut back to its district. What is left is the street (or
 * block, sector or landmark), the town and any area-level postcode. When only one part is left it is
 * the town alone. Null when nothing safe is left (an empty address, or only numbers).
 *
 * No lookup is made: this works on the text alone, so it costs nothing and cannot fail.
 */
export function approximateArea(address: string | null | undefined): string | null {
  if (typeof address !== 'string') return null;
  const parts: string[] = [];
  for (const raw of address.replace(FULL_UK_POSTCODE, '$1').split(SEPARATORS)) {
    let part = raw.replace(/\s+/g, ' ').trim();
    if (part === '' || WHOLE_UNIT.test(part) || BARE_NUMBER.test(part)) continue;
    // A leading unit can be followed by a leading number ("Flat 3 12 Main Street"); strip until stable.
    for (let guard = 0; guard < 3; guard += 1) {
      const stripped = part.replace(LEADING_UNIT, '').replace(LEADING_NUMBER, '').trim();
      if (stripped === part) break;
      part = stripped;
    }
    part = part.replace(/^[\s.:#-]+|[\s.:#-]+$/g, '');
    if (part === '' || WHOLE_UNIT.test(part) || BARE_NUMBER.test(part)) continue;
    if (parts.at(-1)?.toLowerCase() === part.toLowerCase()) continue;
    parts.push(part);
  }
  // With no street recognised (one part left), what is left is the town.
  return parts.length === 0 ? null : parts.join(', ');
}

// ---------------------------------------------------------------------------------------------
// The approximate circle

export interface Circle {
  latitude: number;
  longitude: number;
  radiusMeters: number;
}

const round5 = (value: number) => Math.round(value * 1e5) / 1e5;

/**
 * A circle that contains the point without saying where in it. The centre is the point snapped to a
 * grid about 555 metres square (the east-west step widens with latitude so the cell stays that
 * size), so the point is never more than about 390 metres from the centre, and the radius is 500.
 * The exact coordinates cannot be recovered from it.
 */
export function approximateCircle(point: { latitude: number; longitude: number }): Circle {
  const latitude = Math.round(point.latitude / APPROXIMATE_GRID_DEGREES) * APPROXIMATE_GRID_DEGREES;
  const cosine = Math.max(0.2, Math.cos((latitude * Math.PI) / 180));
  const longitudeStep = APPROXIMATE_GRID_DEGREES / cosine;
  const longitude = Math.round(point.longitude / longitudeStep) * longitudeStep;
  return {
    latitude: round5(latitude),
    longitude: round5(longitude),
    radiusMeters: APPROXIMATE_RADIUS_METERS,
  };
}

// ---------------------------------------------------------------------------------------------
// listMyMatches

export interface MatchRowResult {
  tripId: string;
  riderFirstName: string;
  area: string;
  decision: MatchDecision;
  deadline: number | null;
  revealed: boolean;
  pickup?: { address: string; latitude: number; longitude: number };
  approximate?: Circle;
}

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

function firstName(value: unknown): string {
  const text = typeof value === 'string' ? value.trim() : '';
  return text.split(/\s+/)[0] || 'Colleague';
}

function decisionOf(trip: DocumentSnapshot): RevealFacts['decision'] {
  const decision: unknown = trip.get('driverDecision');
  if (typeof decision !== 'object' || decision === null) return null;
  const { status, deadline } = decision as { status?: unknown; deadline?: unknown };
  return { status, deadlineMs: deadline instanceof Timestamp ? deadline.toMillis() : null };
}

/**
 * The rides the calling company driver has been matched to and has not yet started, as a view that is
 * safe before the driver has accepted: the rider's first name and an approximate area, a circle, and
 * the decision with its deadline. The exact address and coordinates are in the answer only for a ride
 * that has been revealed, and the response never holds both a circle and the exact pickup.
 */
export async function listMyMatches(
  deps: { firestore: Firestore; now?: () => number },
  caller: DriverCaller,
): Promise<{ matches: MatchRowResult[] }> {
  requireVerifiedDriver(caller);
  const companyId = typeof caller.companyId === 'string' ? caller.companyId : null;
  // A driver who belongs to no company has no company matches, and learns nothing by asking.
  if (companyId === null) return { matches: [] };
  const now = (deps.now ?? Date.now)();

  const snapshot = await deps.firestore
    .collection('tripRequests')
    .where('matchedDriverId', '==', caller.uid)
    .where('status', '==', 'PICKUP_ASSIGNED')
    .limit(LIST_LIMIT)
    .get();

  const rows: MatchRowResult[] = [];
  for (const trip of snapshot.docs) {
    const data = trip.data();
    if (!isCompanyRide(data) || tenantOf(data) !== companyId) continue;
    const decision = decisionOf(trip);
    const facts: RevealFacts = { status: trip.get('status'), decision, now };
    const state = matchDecision(facts);
    const origin = trip.get('origin') as
      { latitude?: unknown; longitude?: unknown; formattedAddress?: unknown } | undefined;
    const area = approximateArea(
      typeof origin?.formattedAddress === 'string' ? origin.formattedAddress : null,
    );
    const hasPoint = isNumber(origin?.latitude) && isNumber(origin?.longitude);

    const row: MatchRowResult = {
      tripId: trip.id,
      riderFirstName: firstName(trip.get('passengerName')),
      area: area ?? AREA_HIDDEN,
      decision: state,
      deadline: decision?.deadlineMs ?? null,
      revealed: state !== 'OPEN',
    };
    if (state === 'OPEN') {
      // Before the reveal: a circle and nothing exact.
      if (hasPoint) {
        row.approximate = approximateCircle({
          latitude: origin!.latitude as number,
          longitude: origin!.longitude as number,
        });
      }
    } else if (hasPoint && typeof origin?.formattedAddress === 'string') {
      row.pickup = {
        address: origin.formattedAddress,
        latitude: origin.latitude as number,
        longitude: origin.longitude as number,
      };
    }
    rows.push(row);
  }
  // The ones waiting for an answer first, the soonest deadline first.
  rows.sort(
    (a, b) =>
      Number(b.decision === 'OPEN') - Number(a.decision === 'OPEN') ||
      (a.deadline ?? Infinity) - (b.deadline ?? Infinity),
  );
  return { matches: rows };
}
