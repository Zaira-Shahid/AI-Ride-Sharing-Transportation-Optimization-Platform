import { Timestamp } from 'firebase-admin/firestore';
import { doc, getDoc } from 'firebase/firestore';
import { describe, expect, it } from 'vitest';
import type { ListMyMatchesResult } from '../../packages/tenancy/src';
import { admin } from './support';
import {
  account,
  call,
  founder,
  firestore,
  joined,
  refused,
  result,
  type Account,
  type Founder,
} from './company-support';

// Module A5b: what a company driver may know about a ride before and after accepting it. The rule:
// before they accept, the rider's first name and an approximate area; the exact pickup address and
// coordinates only once the driver accepted, or the window ended and the match stands, or the pickup
// started. Enforced by the listMyMatches function and by the security rules on a direct read.

const ADDRESS = 'House 12, Street 5, F-7/2, Islamabad';
const AREA = 'Street 5, F-7/2, Islamabad';
const LATITUDE = 33.70123;
const LONGITUDE = 73.04567;
const MINUTE = 60_000;

interface World {
  boss: Founder;
  driver: Awaited<ReturnType<typeof joined>>;
  rider: Awaited<ReturnType<typeof joined>>;
}

/** A company with a driver the administrator has approved and a colleague who rides. */
async function world(prefix: string): Promise<World> {
  const boss = await founder(`${prefix}-boss`);
  const driver = await joined(boss, `${prefix}-driver`);
  const rider = await joined(boss, `${prefix}-rider`);
  await firestore()
    .doc(`companies/${boss.companyId}/members/${driver.uid}`)
    .update({ canDrive: true });
  return { boss, driver, rider };
}

interface SeedOptions {
  status?: string;
  /** null leaves the ride with no driverDecision at all (matched before windows existed). */
  decision?: { status: 'OPEN' | 'CONFIRMED'; deadlineMs: number } | null;
  companyId?: string | null;
  riderName?: string;
}

async function seedTrip(w: World, options: SeedOptions = {}) {
  const decision =
    options.decision === undefined
      ? { status: 'OPEN' as const, deadlineMs: Date.now() + 10 * MINUTE }
      : options.decision;
  const companyId = options.companyId === undefined ? w.boss.companyId : options.companyId;
  const ref = firestore().collection('tripRequests').doc();
  await ref.set({
    passengerId: w.rider.uid,
    passengerName: options.riderName ?? 'Rana Rider',
    ...(companyId ? { companyId } : {}),
    matchedDriverId: w.driver.uid,
    status: options.status ?? 'PICKUP_ASSIGNED',
    origin: { latitude: LATITUDE, longitude: LONGITUDE, formattedAddress: ADDRESS },
    destination: { latitude: 33.72, longitude: 73.06, formattedAddress: '5 Blue Area, Islamabad' },
    ...(decision
      ? {
          driverDecision: {
            status: decision.status,
            deadline: Timestamp.fromMillis(decision.deadlineMs),
          },
        }
      : {}),
  });
  return ref.id;
}

const matchesOf = async (who: Account) =>
  (await result<ListMyMatchesResult>(who.client, 'listMyMatches')).matches;

const canRead = async (who: Account, tripId: string) => {
  try {
    await getDoc(doc(who.client.firestore, 'tripRequests', tripId));
    return true;
  } catch (error) {
    if ((error as { code?: string }).code === 'permission-denied') return false;
    throw error;
  }
};

describe('before the driver accepts', () => {
  it('shows the rider’s first name and an approximate area, never the exact pickup', async () => {
    const w = await world('mm-pre');
    const tripId = await seedTrip(w);

    const [match, ...others] = await matchesOf(w.driver);
    expect(others).toEqual([]);
    expect(match).toMatchObject({
      tripId,
      riderFirstName: 'Rana',
      area: AREA,
      decision: 'OPEN',
      revealed: false,
    });
    expect(match!.deadline).toBeGreaterThan(Date.now());
    expect(match!.pickup).toBeUndefined();

    // A circle that contains the real point but is not it.
    const circle = match!.approximate!;
    expect(circle.radiusMeters).toBe(500);
    expect(circle.latitude).not.toBe(LATITUDE);
    expect(circle.longitude).not.toBe(LONGITUDE);
    const metres = Math.hypot(
      (circle.latitude - LATITUDE) * 111_320,
      (circle.longitude - LONGITUDE) * 111_320 * Math.cos((LATITUDE * Math.PI) / 180),
    );
    expect(metres).toBeLessThan(500);
  });

  it('puts nothing exact anywhere in the response', async () => {
    const w = await world('mm-pre-text');
    await seedTrip(w, { riderName: 'Rana Maryam Rider' });
    const text = JSON.stringify(await matchesOf(w.driver));
    for (const secret of [
      ADDRESS,
      'House 12',
      String(LATITUDE),
      String(LONGITUDE),
      '33.7012',
      '73.0456',
      'Maryam',
      'Rider',
      w.rider.uid,
      '5 Blue Area',
    ]) {
      expect(text, secret).not.toContain(secret);
    }
  });

  it('closes the ride document itself to its matched driver', async () => {
    const w = await world('mm-pre-rules');
    const tripId = await seedTrip(w);
    expect(await canRead(w.driver, tripId)).toBe(false);
    // The rider, and only the rider, still reads their own request.
    expect(await canRead(w.rider, tripId)).toBe(true);
  });

  it('is the same for a window that has not ended by a hair', async () => {
    const w = await world('mm-pre-edge');
    const tripId = await seedTrip(w, {
      decision: { status: 'OPEN', deadlineMs: Date.now() + 30_000 },
    });
    expect((await matchesOf(w.driver))[0]).toMatchObject({ decision: 'OPEN', revealed: false });
    expect(await canRead(w.driver, tripId)).toBe(false);
  });
});

describe('the three ways the exact pickup is revealed', () => {
  it('reveals it when the driver explicitly accepts', async () => {
    const w = await world('mm-accept');
    const tripId = await seedTrip(w);
    expect(await canRead(w.driver, tripId)).toBe(false);

    expect(await result(w.driver.client, 'confirmMatchedRider', { tripId })).toEqual({
      status: 'confirmed',
    });

    const [match] = await matchesOf(w.driver);
    expect(match).toMatchObject({ tripId, decision: 'CONFIRMED', revealed: true });
    expect(match!.pickup).toEqual({
      address: ADDRESS,
      latitude: LATITUDE,
      longitude: LONGITUDE,
    });
    expect(match!.approximate).toBeUndefined();
    expect(await canRead(w.driver, tripId)).toBe(true);
  });

  it('reveals it when the window ends and the match stands', async () => {
    const w = await world('mm-standing');
    const tripId = await seedTrip(w, {
      decision: { status: 'OPEN', deadlineMs: Date.now() - 1_000 },
    });

    const [match] = await matchesOf(w.driver);
    expect(match).toMatchObject({ decision: 'STANDING', revealed: true });
    expect(match!.pickup).toEqual({ address: ADDRESS, latitude: LATITUDE, longitude: LONGITUDE });
    expect(match!.approximate).toBeUndefined();
    expect(await canRead(w.driver, tripId)).toBe(true);
  });

  it('reveals it once the pickup has started, and then the ride is no longer a match to answer', async () => {
    const w = await world('mm-started');
    const tripId = await seedTrip(w, { status: 'DRIVER_ARRIVING' });
    expect(await canRead(w.driver, tripId)).toBe(true);
    expect(await matchesOf(w.driver)).toEqual([]);
  });

  it('reveals a match that is final at once (a window of 0)', async () => {
    const w = await world('mm-zero');
    const tripId = await seedTrip(w, {
      decision: { status: 'CONFIRMED', deadlineMs: Date.now() },
    });
    expect((await matchesOf(w.driver))[0]).toMatchObject({ decision: 'CONFIRMED', revealed: true });
    expect(await canRead(w.driver, tripId)).toBe(true);
  });

  it('reveals a company ride that was matched before decisions existed', async () => {
    const w = await world('mm-legacy');
    const tripId = await seedTrip(w, { decision: null });
    expect((await matchesOf(w.driver))[0]).toMatchObject({ revealed: true });
    expect(await canRead(w.driver, tripId)).toBe(true);
  });
});

describe('who sees what', () => {
  it('lists a driver’s own matches soonest deadline first, the ones waiting for an answer before the rest', async () => {
    const w = await world('mm-order');
    const later = await seedTrip(w, {
      decision: { status: 'OPEN', deadlineMs: Date.now() + 20 * MINUTE },
    });
    const sooner = await seedTrip(w, {
      decision: { status: 'OPEN', deadlineMs: Date.now() + 5 * MINUTE },
    });
    const accepted = await seedTrip(w, {
      decision: { status: 'CONFIRMED', deadlineMs: Date.now() + MINUTE },
    });
    expect((await matchesOf(w.driver)).map((match) => match.tripId)).toEqual([
      sooner,
      later,
      accepted,
    ]);
  });

  it('keeps one driver’s matches from another driver in the same company', async () => {
    const w = await world('mm-other-driver');
    const colleague = await joined(w.boss, 'mm-other-driver-colleague');
    await firestore()
      .doc(`companies/${w.boss.companyId}/members/${colleague.uid}`)
      .update({ canDrive: true });
    const tripId = await seedTrip(w, { decision: { status: 'CONFIRMED', deadlineMs: Date.now() } });

    expect(await matchesOf(colleague)).toEqual([]);
    expect(await canRead(colleague, tripId)).toBe(false);
  });

  it('never shows another company’s ride', async () => {
    const w = await world('mm-other-co');
    const other = await world('mm-other-co-b');
    // A ride of the other company, wrongly pointing at this driver: it is not shown.
    await seedTrip({ ...other, driver: w.driver });
    expect(await matchesOf(w.driver)).toEqual([]);
  });

  it('answers a driver who is in no company with nothing, and leaves a consumer ride as it was', async () => {
    const consumer = await account('mm-consumer');
    await admin().auth.setCustomUserClaims(consumer.uid, { role: 'DRIVER' });
    await consumer.user.getIdToken(true);
    const rider = await account('mm-consumer-rider');
    const ref = firestore().collection('tripRequests').doc();
    await ref.set({
      passengerId: rider.uid,
      passengerName: 'Pat Passenger',
      matchedDriverId: consumer.uid,
      status: 'PICKUP_ASSIGNED',
      origin: { latitude: LATITUDE, longitude: LONGITUDE, formattedAddress: ADDRESS },
    });

    expect(await matchesOf(consumer)).toEqual([]);
    // A consumer ride has no driverDecision, so its driver reads it as before.
    expect(await canRead(consumer, ref.id)).toBe(true);
  });

  it('is not available to someone who is not an approved driver, or not signed in as an employee', async () => {
    const w = await world('mm-refused');
    const plain = await joined(w.boss, 'mm-refused-plain');
    await expect(call(plain.client, 'listMyMatches')).rejects.toMatchObject(
      refused('permission-denied'),
    );
    const outsider = await account('mm-refused-outsider');
    await expect(call(outsider.client, 'listMyMatches')).rejects.toMatchObject(
      refused('permission-denied'),
    );
  });

  it('stops listing a ride the moment its driver declines it', async () => {
    const w = await world('mm-declined');
    const tripId = await seedTrip(w);
    expect(await matchesOf(w.driver)).toHaveLength(1);
    await firestore()
      .doc(`tripRequests/${tripId}`)
      .update({ matchedDriverId: null, status: 'SEARCHING' });
    expect(await matchesOf(w.driver)).toEqual([]);
    expect(await canRead(w.driver, tripId)).toBe(false);
  });
});

describe('the approximate area of an address the driver is not given in full', () => {
  it('is the same without a house number whatever the order the address is written in', async () => {
    const w = await world('mm-area');
    await firestore()
      .collection('tripRequests')
      .doc()
      .set({
        passengerId: w.rider.uid,
        passengerName: 'Rana',
        companyId: w.boss.companyId,
        matchedDriverId: w.driver.uid,
        status: 'PICKUP_ASSIGNED',
        origin: {
          latitude: 31.5204,
          longitude: 74.3587,
          formattedAddress: 'Flat 3B, Block C, Gulberg III, Lahore',
        },
        driverDecision: {
          status: 'OPEN',
          deadline: Timestamp.fromMillis(Date.now() + 10 * MINUTE),
        },
      });
    expect((await matchesOf(w.driver))[0]!.area).toBe('Block C, Gulberg III, Lahore');
  });
});
