import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { TEST_PORTS } from '../test-ports';
import { callAs, expectNoAccessibilityViolations } from './company-console-support';
import { PASSWORD, createAccount, firestoreDocs, uniqueEmail } from './helpers';

// Spoken output in the employee app (module A6b): captions always, speech only when the person turns
// spoken updates on, the settings that persist, and the rule that nothing said or captioned carries an
// exact address. The browser's speechSynthesis is replaced by a recorder, so what the app asks the
// device to say is read back exactly. That proves what the app asks for; it does not prove how the
// phone's real voice sounds, which is checked by hand on a phone and reported separately.
// See docs/a6-voice-design.md.

const APP_URL = `http://localhost:${TEST_PORTS.employee}`;
const APP_NAME = 'RideMesh Work';
const ADDRESS = 'House 12, Street 5, F-7/2, Islamabad';
const MINUTE = 60_000;

test.use({ locale: 'en-GB', timezoneId: 'Europe/London' });

interface Spoken {
  text: string;
  rate: number;
  lang: string;
}

/** Replaces the browser's speech engine with one that records what it is asked to say. */
async function recordSpeech(page: Page, options: { neverFinishes?: boolean } = {}) {
  await page.addInitScript((neverFinishes: boolean) => {
    const spoken: { text: string; rate: number; lang: string }[] = [];
    (globalThis as unknown as { __spoken: typeof spoken }).__spoken = spoken;
    class Utterance {
      text = '';
      rate = 1;
      lang = '';
      onend: ((event: unknown) => void) | null = null;
      onstart: ((event: unknown) => void) | null = null;
    }
    (globalThis as unknown as { SpeechSynthesisUtterance: unknown }).SpeechSynthesisUtterance =
      Utterance;
    Object.defineProperty(globalThis, 'speechSynthesis', {
      configurable: true,
      value: {
        speaking: false,
        onvoiceschanged: null,
        getVoices: () => [],
        speak(utterance: Utterance) {
          spoken.push({ text: utterance.text, rate: utterance.rate, lang: utterance.lang });
          if (!neverFinishes) setTimeout(() => utterance.onend?.({}), 30);
        },
        cancel() {},
        pause() {},
        resume() {},
      },
    });
  }, options.neverFinishes === true);
}

/** A browser with no speech engine at all. */
async function removeSpeech(page: Page) {
  await page.addInitScript(() => {
    Reflect.deleteProperty(globalThis, 'speechSynthesis');
  });
}

const spokenSoFar = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as { __spoken: Spoken[] }).__spoken ?? []);

async function company(name: string) {
  const email = uniqueEmail('voice-founder');
  await createAccount(email, null, true, 'Fiona Founder');
  const created = (await callAs(email, 'createCompany', { name, ownerName: 'Fiona Founder' })) as {
    companyId: string;
  };
  return { email, companyId: created.companyId };
}

async function joinedEmployee(boss: { email: string }, prefix: string, name: string) {
  const email = uniqueEmail(prefix);
  const uid = await createAccount(email, null, true, name);
  const invited = (await callAs(boss.email, 'inviteEmployee', {
    email,
    companyRole: 'EMPLOYEE',
  })) as { code: string };
  await callAs(email, 'acceptInvitation', { code: invited.code, name });
  return { email, uid, name };
}

async function signInInApp(page: Page, email: string) {
  await page.goto(APP_URL);
  await expect(page.getByRole('heading', { name: APP_NAME })).toBeVisible();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Ride' })).toBeVisible();
}

const seeded: string[] = [];
test.afterEach(async () => {
  for (const path of seeded.splice(0)) {
    await fetch(`${firestoreDocs}/${path}`, {
      method: 'DELETE',
      headers: { authorization: 'Bearer owner' },
    }).catch(() => undefined);
  }
});

async function seedNotice(recipientId: string, message: string) {
  const response = await fetch(`${firestoreDocs}/notifications`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer owner' },
    body: JSON.stringify({
      fields: {
        recipientId: { stringValue: recipientId },
        type: { stringValue: 'DRIVER_DELAYED' },
        message: { stringValue: message },
        relatedEntity: { stringValue: 'tripRequests/seeded' },
        read: { booleanValue: false },
        createdAt: { timestampValue: new Date().toISOString() },
      },
    }),
  });
  expect(response.ok).toBe(true);
  const name = ((await response.json()) as { name: string }).name;
  seeded.push(name.slice(name.indexOf('/notifications/') + 1));
}

/** Signs in with one old notice already there, and waits until the app has taken it as the starting point. */
async function signedInWithBaseline(page: Page, prefix: string) {
  const boss = await company(`${prefix} Ltd`);
  const employee = await joinedEmployee(boss, prefix, 'Eve Employee');
  // Fresh on purpose: an old one would be kept quiet by the age limit, proving nothing about the
  // starting point.
  await seedNotice(employee.uid, 'Before you opened the app.');
  await signInInApp(page, employee.email);
  await expect(page.getByRole('tab', { name: 'Updates, 1 new' })).toBeVisible();
  return { boss, employee };
}

const openProfile = (page: Page) => page.getByRole('tab', { name: /Profile/ }).click();
const caption = (page: Page) => page.getByTestId('caption-bar');
const speakUpdates = (page: Page) => page.getByRole('switch', { name: 'Speak updates' });

test.describe('spoken updates', () => {
  test('are off by default: a new update is written but never spoken, and the old ones are not announced at all', async ({
    page,
  }) => {
    await recordSpeech(page);
    const { employee } = await signedInWithBaseline(page, 'voice-default');
    await expect(caption(page)).toHaveText('');
    await seedNotice(employee.uid, 'Your driver is delayed by about 5 minutes.');
    await expect(caption(page)).toContainText('Your driver is delayed by about 5 minutes.');
    await page.waitForTimeout(500);
    expect(await spokenSoFar(page)).toEqual([]);

    await openProfile(page);
    await expect(speakUpdates(page)).not.toBeChecked();
    await expect(page.getByLabel('Voice settings')).toContainText(
      'Your driver is delayed by about 5 minutes.',
    );
    // What was there before the app opened is not read out or listed.
    await expect(page.getByLabel('Voice settings')).not.toContainText('Before you opened');
    await expect(page.getByLabel('Voice settings')).toContainText(
      'Voice commands are not available yet.',
    );
  });

  test('speak each new update once, in English, when turned on; the choice survives a reload', async ({
    page,
  }) => {
    await recordSpeech(page);
    const { employee } = await signedInWithBaseline(page, 'voice-on');
    await openProfile(page);
    await speakUpdates(page).click();
    await expect(speakUpdates(page)).toBeChecked();

    await seedNotice(employee.uid, 'Route changed to pick up another colleague.');
    await expect.poll(async () => (await spokenSoFar(page)).length).toBe(1);
    const [first] = await spokenSoFar(page);
    expect(first).toEqual({
      text: 'Route changed to pick up another colleague.',
      rate: 1,
      lang: 'en-GB',
    });
    await page.waitForTimeout(1500);
    expect(await spokenSoFar(page)).toHaveLength(1);

    await page.reload();
    await expect(page.getByRole('tab', { name: 'Ride' })).toBeVisible();
    await openProfile(page);
    await expect(speakUpdates(page)).toBeChecked();
  });

  test('stop when the master Voice switch is off, and captions carry on', async ({ page }) => {
    await recordSpeech(page);
    const { employee } = await signedInWithBaseline(page, 'voice-master');
    await openProfile(page);
    await speakUpdates(page).click();
    await page.getByRole('switch', { name: 'Voice', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Test voice' })).toHaveCount(0);

    await seedNotice(employee.uid, 'Driver delayed. New time is 8:45.');
    await expect(caption(page)).toContainText('Driver delayed. New time is 8:45.');
    await page.waitForTimeout(500);
    expect(await spokenSoFar(page)).toEqual([]);
  });

  test('speak at the chosen speed, and "Test voice" says a sample', async ({ page }) => {
    await recordSpeech(page);
    await signedInWithBaseline(page, 'voice-speed');
    await openProfile(page);
    await page.getByRole('radio', { name: 'Fast speed' }).click();
    await page.getByRole('button', { name: 'Test voice' }).click();
    await expect.poll(async () => (await spokenSoFar(page)).length).toBe(1);
    expect((await spokenSoFar(page))[0]).toMatchObject({
      text: 'This is how RideMesh Work will sound.',
      rate: 1.25,
    });
    await page.getByRole('radio', { name: 'Slow speed' }).click();
    await page.getByRole('button', { name: 'Test voice' }).click();
    await expect.poll(async () => (await spokenSoFar(page)).length).toBe(2);
    expect((await spokenSoFar(page))[1]?.rate).toBe(0.75);
  });

  test('on a device that cannot speak, say so plainly, and still show every message as text', async ({
    page,
  }) => {
    await removeSpeech(page);
    const { employee } = await signedInWithBaseline(page, 'voice-none');
    await openProfile(page);
    await expect(page.getByLabel('Voice settings')).toContainText(
      'This device cannot speak out loud. Messages will still appear as text.',
    );
    await expect(page.getByRole('button', { name: 'Test voice' })).toHaveCount(0);
    await seedNotice(employee.uid, 'Your ride was moved to a new driver.');
    await expect(caption(page)).toContainText('Your ride was moved to a new driver.');
  });
});

test.describe('the caption bar', () => {
  test('is a polite live region, can be dismissed, and has no accessibility violations', async ({
    page,
  }) => {
    await recordSpeech(page);
    const { employee } = await signedInWithBaseline(page, 'voice-caption');
    await expect(caption(page)).toHaveAttribute('aria-live', 'polite');
    await seedNotice(employee.uid, 'Driver delayed. New time is 9:10.');
    await expect(caption(page)).toContainText('Driver delayed. New time is 9:10.');
    await expectNoAccessibilityViolations(page);
    await page.getByRole('button', { name: 'Dismiss message' }).click();
    await expect(caption(page)).toHaveText('');
  });

  test('the voice settings have no accessibility violations', async ({ page }) => {
    await recordSpeech(page);
    await signedInWithBaseline(page, 'voice-axe');
    await openProfile(page);
    await expect(page.getByLabel('Voice settings')).toBeVisible();
    await expectNoAccessibilityViolations(page);
  });
});

const s = (stringValue: string) => ({ stringValue });
const n = (value: number) => ({ doubleValue: value });
const at = (ms: number) => ({ timestampValue: new Date(ms).toISOString() });
const place = (latitude: number, longitude: number, address?: string) => ({
  mapValue: {
    fields: {
      latitude: n(latitude),
      longitude: n(longitude),
      ...(address ? { formattedAddress: s(address) } : {}),
    },
  },
});

/** Writes a document through the emulator's owner door; it is removed after the test. */
async function put(path: string, fields: Record<string, unknown>) {
  seeded.push(path);
  const response = await fetch(`${firestoreDocs}/${path}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', authorization: 'Bearer owner' },
    body: JSON.stringify({ fields }),
  });
  expect(response.ok, await response.clone().text()).toBe(true);
}

/** Changes some fields of a document that is already there. */
async function change(path: string, fields: Record<string, unknown>) {
  const mask = Object.keys(fields)
    .map((key) => `updateMask.fieldPaths=${key}`)
    .join('&');
  const response = await fetch(`${firestoreDocs}/${path}?${mask}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', authorization: 'Bearer owner' },
    body: JSON.stringify({ fields }),
  });
  expect(response.ok, await response.clone().text()).toBe(true);
}

async function approvedDriver(prefix: string) {
  const boss = await company('Voice Match Ltd');
  const driver = await joinedEmployee(boss, `${prefix}-driver`, 'Dan Driver');
  await callAs(driver.email, 'applyToDrive');
  await callAs(driver.email, 'saveEmployeeVehicle', {
    type: 'CAR',
    make: 'Toyota',
    model: 'Corolla',
    plateNumber: `E2E-${Date.now() % 100000}-V`,
  });
  await callAs(driver.email, 'setEmployeeVehicleCapacity', { seatCapacity: 3 });
  await callAs(boss.email, 'approveEmployeeDriver', { uid: driver.uid });
  const rider = await joinedEmployee(boss, `${prefix}-rider`, 'Rana Maryam Rider');

  return { boss, driver, rider };
}

/** A company ride matched to the driver and waiting for their answer, as the batch run leaves it. */
async function seedMatch({ boss, driver, rider }: Awaited<ReturnType<typeof approvedDriver>>) {
  const ids = { trip: `e2e-trip-${randomUUID()}`, journey: `e2e-journey-${randomUUID()}` };
  const plan = `e2e-plan-${randomUUID()}`;
  await put(`driverJourneys/${ids.journey}`, {
    driverId: s(driver.uid),
    companyId: s(boss.companyId),
    status: s('MATCHING'),
    origin: place(33.69, 73.03),
    destination: place(33.74, 73.09),
    availableSeats: { integerValue: '2' },
    matchedTripRequestIds: { arrayValue: { values: [s(ids.trip)] } },
  });
  await put(`journeyPlans/${plan}`, {
    journeyId: s(ids.journey),
    driverId: s(driver.uid),
    requestIds: { arrayValue: { values: [s(ids.trip)] } },
    stops: {
      arrayValue: {
        values: [
          { mapValue: { fields: { kind: s('pickup'), requestId: s(ids.trip) } } },
          { mapValue: { fields: { kind: s('dropoff'), requestId: s(ids.trip) } } },
        ],
      },
    },
    totalDistanceMeters: { integerValue: '1000' },
    totalDurationSeconds: { integerValue: '300' },
    version: { integerValue: '1' },
    createdAt: { timestampValue: new Date().toISOString() },
  });
  await put(`tripRequests/${ids.trip}`, {
    passengerId: s(rider.uid),
    passengerName: s('Rana Maryam Rider'),
    companyId: s(boss.companyId),
    matchedDriverId: s(driver.uid),
    matchedJourneyId: s(ids.journey),
    assignedPlanId: s(plan),
    status: s('PICKUP_ASSIGNED'),
    estimatedDistance: { integerValue: '1000' },
    estimatedDuration: { integerValue: '300' },
    origin: {
      mapValue: {
        fields: {
          latitude: n(33.70123),
          longitude: n(73.04567),
          formattedAddress: s(ADDRESS),
        },
      },
    },
    destination: {
      mapValue: {
        fields: {
          latitude: n(33.72),
          longitude: n(73.06),
          formattedAddress: s('5 Blue Area, Islamabad'),
        },
      },
    },
    driverDecision: {
      mapValue: {
        fields: {
          status: s('OPEN'),
          deadline: { timestampValue: new Date(Date.now() + 10 * MINUTE).toISOString() },
        },
      },
    },
  });
  await put(`drivers/${driver.uid}`, { currentJourneyId: s(ids.journey) });
}

test.describe('urgent messages', () => {
  test('a new match cuts in on an ordinary message that is still being spoken', async ({
    page,
  }) => {
    // A voice that never finishes: anything that only waits its turn would wait twenty seconds.
    await recordSpeech(page, { neverFinishes: true });
    const people = await approvedDriver('voice-urgent');
    await signInInApp(page, people.driver.email);
    await openProfile(page);
    await speakUpdates(page).click();
    await page.getByRole('button', { name: 'Test voice' }).click();
    await expect.poll(async () => (await spokenSoFar(page)).length).toBe(1);
    // "Test voice" is itself urgent, so let it end by its time limit before the ordinary one.
    await page.waitForTimeout(21_000);
    await seedNotice(people.driver.uid, 'Route changed to pick up another colleague.');
    await expect.poll(async () => (await spokenSoFar(page)).length).toBe(2);

    const started = Date.now();
    await seedMatch(people);
    await expect
      .poll(async () => (await spokenSoFar(page))[2]?.text ?? '', { timeout: 12_000 })
      .toMatch(/^New match\./);
    expect(Date.now() - started).toBeLessThan(12_000);
  });
});

test.describe('ride status', () => {
  test('says matched, released, matched again and cancelled, and never the exact addresses', async ({
    page,
  }) => {
    await recordSpeech(page);
    const boss = await company('Voice Ride Ltd');
    const employee = await joinedEmployee(boss, 'voice-ride', 'Eve Employee');
    const trip = `tripRequests/e2e-trip-${randomUUID()}`;
    await put(trip, {
      passengerId: s(employee.uid),
      passengerName: s('Eve'),
      companyId: s(boss.companyId),
      status: s('SEARCHING'),
      estimatedDistance: { integerValue: '1000' },
      estimatedDuration: { integerValue: '300' },
      origin: place(33.70123, 73.04567, ADDRESS),
      destination: place(33.72, 73.06, '5 Blue Area, Islamabad'),
      createdAt: at(Date.now()),
      requestedAt: at(Date.now()),
      requestedDepartureTime: at(Date.now() + 30 * MINUTE),
    });
    await signInInApp(page, employee.email);
    // The Trips tab shows the ride, so the app has its starting point.
    await page.getByRole('tab', { name: /Trips/ }).click();
    await expect(page.getByText('Blue Area').first()).toBeVisible();
    await openProfile(page);
    await speakUpdates(page).click();
    expect(await spokenSoFar(page)).toEqual([]);

    const spokenTexts = async () => (await spokenSoFar(page)).map((entry) => entry.text);
    const matched = 'Your ride is matched. Sana is your driver.';
    const released = 'Your driver is no longer available. We are finding you a new driver.';
    const steps: [Record<string, unknown>, string][] = [
      [{ status: s('MATCHED'), driverName: s('Sana') }, matched],
      [{ status: s('SEARCHING'), driverName: { nullValue: null } }, released],
      [{ status: s('MATCHED'), driverName: s('Sana') }, matched],
      [{ status: s('DRIVER_ARRIVING') }, 'Sana is on the way to pick you up.'],
      [{ status: s('CANCELLED') }, 'Your ride was cancelled.'],
    ];
    const expected: string[] = [];
    for (const [fields, text] of steps) {
      await change(trip, fields);
      expected.push(text);
      await expect.poll(spokenTexts).toEqual(expected);
      await expect(caption(page)).toContainText(text);
    }
    const everything = (await spokenTexts()).join(' ');
    for (const secret of ['House 12', 'Blue Area', '33.70123', '73.04567']) {
      expect(everything).not.toContain(secret);
    }
  });
});

test.describe('privacy', () => {
  test('a new match is announced with a first name and a general area, never the exact pickup', async ({
    page,
  }) => {
    await recordSpeech(page);
    const people = await approvedDriver('voice-match');
    await signInInApp(page, people.driver.email);
    await openProfile(page);
    await speakUpdates(page).click();

    // A match arrives after the app is open.
    await seedMatch(people);

    await expect.poll(async () => (await spokenSoFar(page)).length, { timeout: 30_000 }).toBe(1);
    const [said] = await spokenSoFar(page);
    expect(said?.text).toMatch(/^New match\. Rana is near /);
    for (const secret of ['House 12', 'Maryam', '33.70123', '73.04567', '5 Blue Area']) {
      expect(said?.text).not.toContain(secret);
      await expect(caption(page)).not.toContainText(secret);
    }
    await openProfile(page);
    await expect(page.getByLabel('Voice settings')).not.toContainText('House 12');
  });
});
