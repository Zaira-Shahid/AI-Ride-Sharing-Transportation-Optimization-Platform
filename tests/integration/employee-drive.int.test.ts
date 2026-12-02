import { Timestamp } from 'firebase-admin/firestore';
import { describe, expect, it } from 'vitest';
import { AuthFlowError } from '../../packages/firebase/src/auth-errors';
import {
  acceptMatch,
  applyToDrive,
  declineMatch,
  listMyMatches,
  requestEmployeeDriverReview,
  saveEmployeeVehicle,
  setEmployeeVehicleCapacity,
  subscribeToMembership,
  type MembershipData,
} from '../../packages/firebase/src/employee';
import {
  subscribeToJourneyPlanStops,
  type JourneyPlanStop,
} from '../../packages/firebase/src/journeyPlan';
import { admin } from './support';
import { account, auditOf, call, doc, firestore, founder, joined, result } from './company-support';

// Module A5b: the employee app's driving wrappers against the real functions, rules and emulators, and
// the one change to shared code the new privacy rule needs: the driver Home's list of passengers falls
// back to the server's safe view while a ride's exact places are withheld.

const ADDRESS = 'House 12, Street 5, F-7/2, Islamabad';
const AREA = 'Street 5, F-7/2, Islamabad';
const MINUTE = 60_000;
let plateCounter = 0;
const plate = () => `DRV-${Date.now() % 100000}-${plateCounter++}`;

async function refusal(work: Promise<unknown>) {
  const error = await work.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(AuthFlowError);
  return error as AuthFlowError;
}

describe('applying, the vehicle and the review', () => {
  it('walks an employee from applying to being reviewed, and from a rejection to another review', async () => {
    const boss = await founder('drv-flow-boss');
    const worker = await joined(boss, 'drv-flow-worker');

    await expect(applyToDrive(worker.client)).resolves.toEqual({ status: 'applied' });
    await expect(applyToDrive(worker.client)).resolves.toEqual({ status: 'unchanged' });
    expect(await doc(`drivers/${worker.uid}`)).toMatchObject({ verificationStatus: 'PENDING' });
    expect(
      (await doc(`companies/${boss.companyId}/members/${worker.uid}`))?.driverRequestedAt,
    ).toBeTruthy();

    await saveEmployeeVehicle(worker.client, {
      type: 'CAR',
      make: 'Toyota',
      model: 'Corolla',
      plateNumber: plate(),
    });
    await expect(setEmployeeVehicleCapacity(worker.client, { seatCapacity: 3 })).resolves.toEqual({
      status: 'updated',
    });
    expect(await doc(`vehicles/${worker.uid}`)).toMatchObject({
      verificationStatus: 'PENDING',
      seatCapacity: 3,
    });

    // The administrator rejects the vehicle with a reason; the employee asks again.
    await call(boss.client, 'rejectEmployeeDriver', {
      uid: worker.uid,
      target: 'VEHICLE',
      reason: 'The plate is unreadable',
    });
    expect(await doc(`vehicles/${worker.uid}`)).toMatchObject({
      verificationStatus: 'REJECTED',
      verificationReason: 'The plate is unreadable',
    });
    await expect(requestEmployeeDriverReview(worker.client, 'VEHICLE')).resolves.toMatchObject({
      status: expect.any(String) as unknown as string,
    });
    expect((await doc(`vehicles/${worker.uid}`))?.verificationStatus).toBe('PENDING');
  });

  it('refuses a vehicle before the employee has applied, and one with a plate already in use', async () => {
    const boss = await founder('drv-refusals-boss');
    const first = await joined(boss, 'drv-refusals-first');
    const second = await joined(boss, 'drv-refusals-second');

    const early = await refusal(
      saveEmployeeVehicle(first.client, {
        type: 'CAR',
        make: 'A',
        model: 'B',
        plateNumber: plate(),
      }),
    );
    expect(early.message).toBe('Apply to drive first.');

    const shared = plate();
    await applyToDrive(first.client);
    await applyToDrive(second.client);
    await saveEmployeeVehicle(first.client, {
      type: 'CAR',
      make: 'A',
      model: 'B',
      plateNumber: shared,
    });
    const taken = await refusal(
      saveEmployeeVehicle(second.client, {
        type: 'CAR',
        make: 'C',
        model: 'D',
        plateNumber: shared,
      }),
    );
    expect(taken.kind).toBe('validation');
  });

  it('is not available to an account that is not in a company', async () => {
    const outsider = await account('drv-outsider');
    const error = await refusal(applyToDrive(outsider.client));
    expect(error.kind).toBe('permission');
  });
});

describe('subscribeToMembership', () => {
  function watch(client: Parameters<typeof subscribeToMembership>[0]) {
    const seen: (MembershipData | null)[] = [];
    const stop = subscribeToMembership(
      client,
      (data) => seen.push(data),
      (error) => {
        throw error;
      },
    );
    return { seen, stop };
  }
  const until = async (check: () => boolean, ms = 8_000) => {
    const start = Date.now();
    while (!check()) {
      if (Date.now() - start > ms) throw new Error('Timed out waiting');
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  };

  it('follows the permission live: not allowed, then allowed once the administrator approves', async () => {
    const boss = await founder('drv-member-boss');
    const worker = await joined(boss, 'drv-member-worker');
    const { seen, stop } = watch(worker.client);
    await until(() => seen.length >= 1);
    expect(seen.at(-1)).toEqual({ canDrive: false, driverRequested: false });

    await applyToDrive(worker.client);
    await until(() => seen.at(-1)?.driverRequested === true);
    expect(seen.at(-1)).toEqual({ canDrive: false, driverRequested: true });

    await firestore()
      .doc(`companies/${boss.companyId}/members/${worker.uid}`)
      .update({ canDrive: true });
    await until(() => seen.at(-1)?.canDrive === true);
    stop();
  });

  it('says there is no membership for an account that has not joined, and for nobody signed in', async () => {
    const outsider = await account('drv-member-none');
    const { seen, stop } = watch(outsider.client);
    await until(() => seen.length >= 1);
    expect(seen.at(-1)).toBeNull();
    stop();
  });
});

// A company driver with a ride in the decision window, seeded the way the batch run leaves it.
async function matchedRide(prefix: string, options: { window?: 'OPEN' | 'OVER' } = {}) {
  const boss = await founder(`${prefix}-boss`);
  const driver = await joined(boss, `${prefix}-driver`);
  const rider = await joined(boss, `${prefix}-rider`);
  await firestore()
    .doc(`companies/${boss.companyId}/members/${driver.uid}`)
    .update({ canDrive: true });

  const journeyRef = firestore().collection('driverJourneys').doc();
  const planRef = firestore().collection('journeyPlans').doc();
  const tripRef = firestore().collection('tripRequests').doc();
  const deadline = options.window === 'OVER' ? Date.now() - 1_000 : Date.now() + 10 * MINUTE;
  await journeyRef.set({
    driverId: driver.uid,
    companyId: boss.companyId,
    status: 'MATCHING',
    origin: { latitude: 33.69, longitude: 73.03 },
    destination: { latitude: 33.74, longitude: 73.09 },
    availableSeats: 2,
    matchedTripRequestIds: [tripRef.id],
  });
  await planRef.set({
    journeyId: journeyRef.id,
    driverId: driver.uid,
    requestIds: [tripRef.id],
    stops: [
      { kind: 'pickup', requestId: tripRef.id },
      { kind: 'dropoff', requestId: tripRef.id },
    ],
    totalDistanceMeters: 1000,
    totalDurationSeconds: 300,
    legs: null,
    version: 1,
    createdAt: Timestamp.now(),
  });
  await tripRef.set({
    passengerId: rider.uid,
    passengerName: 'Rana Rider',
    companyId: boss.companyId,
    matchedDriverId: driver.uid,
    matchedJourneyId: journeyRef.id,
    assignedPlanId: planRef.id,
    status: 'PICKUP_ASSIGNED',
    origin: { latitude: 33.70123, longitude: 73.04567, formattedAddress: ADDRESS },
    destination: { latitude: 33.72, longitude: 73.06, formattedAddress: '5 Blue Area, Islamabad' },
    driverDecision: { status: 'OPEN', deadline: Timestamp.fromMillis(deadline) },
  });
  await firestore()
    .doc(`drivers/${driver.uid}`)
    .set({ currentJourneyId: journeyRef.id }, { merge: true });
  return { boss, driver, rider, tripId: tripRef.id, journeyId: journeyRef.id };
}

describe('accepting and declining through the wrappers', () => {
  it('accepts a match, which reveals the pickup, and a repeat changes nothing', async () => {
    const ride = await matchedRide('drv-accept');
    expect((await listMyMatches(ride.driver.client)).matches[0]).toMatchObject({
      decision: 'OPEN',
      revealed: false,
    });

    await expect(acceptMatch(ride.driver.client, ride.tripId)).resolves.toEqual({
      status: 'confirmed',
    });
    await expect(acceptMatch(ride.driver.client, ride.tripId)).resolves.toEqual({
      status: 'unchanged',
    });
    const [match] = (await listMyMatches(ride.driver.client)).matches;
    expect(match).toMatchObject({ decision: 'CONFIRMED', revealed: true });
    expect(match!.pickup?.address).toBe(ADDRESS);
    expect(await auditOf(`tripRequests/${ride.tripId}`, 'TRIP_CONFIRMED_BY_DRIVER')).toHaveLength(
      1,
    );
  });

  it('declines a match inside the window: the rider is told and the ride leaves the driver’s list', async () => {
    const ride = await matchedRide('drv-decline');
    await expect(declineMatch(ride.driver.client, ride.tripId)).resolves.toEqual({
      status: 'declined',
    });

    expect(await doc(`tripRequests/${ride.tripId}`)).toMatchObject({
      status: 'SEARCHING',
      matchedDriverId: null,
    });
    expect((await listMyMatches(ride.driver.client)).matches).toEqual([]);
    const notices = await firestore()
      .collection('notifications')
      .where('recipientId', '==', ride.rider.uid)
      .get();
    expect(notices.docs.map((entry) => entry.get('type'))).toContain('RELEASED_TO_SEARCHING');
    expect(await auditOf(`tripRequests/${ride.tripId}`, 'TRIP_DECLINED_BY_DRIVER')).toHaveLength(1);
    // The decline is final for this driver: asking again changes nothing.
    await expect(declineMatch(ride.driver.client, ride.tripId)).resolves.toEqual({
      status: 'unchanged',
    });
  });

  it('refuses a decline once the window is over, in the server’s own words, and keeps the match', async () => {
    const ride = await matchedRide('drv-late', { window: 'OVER' });
    const error = await refusal(declineMatch(ride.driver.client, ride.tripId));
    expect(error.message.length).toBeGreaterThan(10);
    expect(error.message).not.toMatch(/\[\d{3}\]/);
    expect(await doc(`tripRequests/${ride.tripId}`)).toMatchObject({
      status: 'PICKUP_ASSIGNED',
      matchedDriverId: ride.driver.uid,
    });
  });

  it('does not let another driver, or someone who is not a driver, answer a ride that is not theirs', async () => {
    const ride = await matchedRide('drv-notmine');
    const colleague = await joined(ride.boss, 'drv-notmine-colleague');
    await firestore()
      .doc(`companies/${ride.boss.companyId}/members/${colleague.uid}`)
      .update({ canDrive: true });
    for (const who of [colleague, ride.rider]) {
      const error = await refusal(acceptMatch(who.client, ride.tripId)).catch(() => null);
      expect(error).not.toBeNull();
    }
    expect((await doc(`tripRequests/${ride.tripId}`))?.driverDecision.status).toBe('OPEN');
    // And an account in no company gets the plain refusal for a missing ride.
    const stranger = await account('drv-notmine-stranger');
    await admin().auth.setCustomUserClaims(stranger.uid, { role: 'DRIVER' });
    await stranger.user.getIdToken(true);
    const error = await refusal(acceptMatch(stranger.client, ride.tripId));
    expect(error.message).toBe('That ride request was not found.');
  });
});

describe('the passengers on the driver Home while a ride’s places are withheld', () => {
  function collect(client: Parameters<typeof subscribeToJourneyPlanStops>[0], journeyId: string) {
    const emissions: JourneyPlanStop[][] = [];
    const errors: unknown[] = [];
    const stop = subscribeToJourneyPlanStops(
      client,
      journeyId,
      (snapshot) => {
        if (snapshot.status === 'ready') emissions.push(snapshot.stops);
      },
      (error) => errors.push(error),
    );
    return { emissions, errors, stop };
  }
  const until = async (check: () => boolean, ms = 20_000) => {
    const start = Date.now();
    while (!check()) {
      if (Date.now() - start > ms) throw new Error('Timed out waiting');
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  };
  const pickupOf = (stops: JourneyPlanStop[] | undefined) =>
    stops?.find((stop) => stop.kind === 'pickup');

  it('shows the first name and the approximate area, then the full address once accepted', async () => {
    const ride = await matchedRide('drv-plan');
    const { emissions, errors, stop } = collect(ride.driver.client, ride.journeyId);

    await until(() => pickupOf(emissions.at(-1))?.passengerName === 'Rana');
    const before = pickupOf(emissions.at(-1))!;
    expect(before.address).toBe(`Near ${AREA}`);
    expect(JSON.stringify(emissions)).not.toContain('House 12');
    expect(errors).toEqual([]);

    await acceptMatch(ride.driver.client, ride.tripId);
    // The ride's document opens to the driver; the list notices on its next look.
    await until(() => pickupOf(emissions.at(-1))?.address === ADDRESS);
    expect(errors).toEqual([]);
    stop();
  });

  it('shows the full address once the window has ended and the match stands', async () => {
    const ride = await matchedRide('drv-plan-over', { window: 'OVER' });
    const { emissions, stop } = collect(ride.driver.client, ride.journeyId);
    await until(() => pickupOf(emissions.at(-1))?.address === ADDRESS);
    stop();
  });

  it('leaves a consumer driver exactly as before: the real name and address at once, no extra call', async () => {
    const driver = await account('drv-plan-consumer-d');
    await admin().auth.setCustomUserClaims(driver.uid, { role: 'DRIVER' });
    await driver.user.getIdToken(true);
    const rider = await account('drv-plan-consumer-r');
    const journeyRef = firestore().collection('driverJourneys').doc();
    const tripRef = firestore().collection('tripRequests').doc();
    await journeyRef.set({
      driverId: driver.uid,
      status: 'MATCHING',
      matchedTripRequestIds: [tripRef.id],
    });
    await firestore()
      .collection('journeyPlans')
      .doc()
      .set({
        journeyId: journeyRef.id,
        driverId: driver.uid,
        stops: [
          { kind: 'pickup', requestId: tripRef.id },
          { kind: 'dropoff', requestId: tripRef.id },
        ],
        version: 1,
        createdAt: Timestamp.now(),
      });
    await tripRef.set({
      passengerId: rider.uid,
      passengerName: 'Pat Passenger',
      matchedDriverId: driver.uid,
      status: 'PICKUP_ASSIGNED',
      origin: { latitude: 33.7, longitude: 73.04, formattedAddress: ADDRESS },
      destination: {
        latitude: 33.72,
        longitude: 73.06,
        formattedAddress: '5 Blue Area, Islamabad',
      },
    });

    const { emissions, errors, stop } = collect(driver.client, journeyRef.id);
    await until(() => pickupOf(emissions.at(-1))?.passengerName === 'Pat Passenger');
    expect(pickupOf(emissions.at(-1))?.address).toBe(ADDRESS);
    expect(errors).toEqual([]);
    stop();
  });
});

describe('the match view is for approved company drivers only', () => {
  it('answers an employee who has not been approved with a plain refusal, and an approved one with their matches', async () => {
    const boss = await founder('drv-only-boss');
    const worker = await joined(boss, 'drv-only-worker');
    const refused_ = await refusal(listMyMatches(worker.client));
    expect(refused_.kind).toBe('permission');
    await firestore()
      .doc(`companies/${boss.companyId}/members/${worker.uid}`)
      .update({ canDrive: true });
    await expect(listMyMatches(worker.client)).resolves.toEqual({ matches: [] });
    expect((await result<{ matches: unknown[] }>(worker.client, 'listMyMatches')).matches).toEqual(
      [],
    );
  });
});
