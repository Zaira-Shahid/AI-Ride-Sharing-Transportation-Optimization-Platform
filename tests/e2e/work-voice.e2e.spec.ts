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
async function recordSpeech(page: Page) {
  await page.addInitScript(() => {
    const spoken: { text: string; rate: number; lang: string }[] = [];
    (window as unknown as { __spoken: typeof spoken }).__spoken = spoken;
    class Utterance {
      text = '';
      rate = 1;
      lang = '';
      onend: ((event: unknown) => void) | null = null;
      onstart: ((event: unknown) => void) | null = null;
    }
    (window as unknown as { SpeechSynthesisUtterance: unknown }).SpeechSynthesisUtterance =
      Utterance;
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: {
        speaking: false,
        onvoiceschanged: null,
        getVoices: () => [],
        speak(utterance: Utterance) {
          spoken.push({ text: utterance.text, rate: utterance.rate, lang: utterance.lang });
          setTimeout(() => utterance.onend?.({}), 30);
        },
        cancel() {},
        pause() {},
        resume() {},
      },
    });
  });
}

/** A browser with no speech engine at all. */
async function removeSpeech(page: Page) {
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, 'speechSynthesis');
  });
}

const spokenSoFar = (page: Page) =>
  page.evaluate(() => (window as unknown as { __spoken: Spoken[] }).__spoken ?? []);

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

async function seedNotice(recipientId: string, message: string, ageMs = 0) {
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
        createdAt: { timestampValue: new Date(Date.now() - ageMs).toISOString() },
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
  await seedNotice(employee.uid, 'Before you opened the app.', 5 * MINUTE);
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

test.describe('privacy', () => {
  test('a new match is announced with a first name and a general area, never the exact pickup', async ({
    page,
  }) => {
    await recordSpeech(page);
    const boss = await company('Voice Match Ltd');
    const driver = await joinedEmployee(boss, 'voice-driver', 'Dan Driver');
    await callAs(driver.email, 'applyToDrive');
    await callAs(driver.email, 'saveEmployeeVehicle', {
      type: 'CAR',
      make: 'Toyota',
      model: 'Corolla',
      plateNumber: `E2E-${Date.now() % 100000}-V`,
    });
    await callAs(driver.email, 'setEmployeeVehicleCapacity', { seatCapacity: 3 });
    await callAs(boss.email, 'approveEmployeeDriver', { uid: driver.uid });
    const rider = await joinedEmployee(boss, 'voice-rider', 'Rana Maryam Rider');

    await signInInApp(page, driver.email);
    await page.getByRole('tab', { name: /Profile/ }).click();
    await speakUpdates(page).click();

    // A match arrives after the app is open.
    const ids = { trip: `e2e-trip-${randomUUID()}`, journey: `e2e-journey-${randomUUID()}` };
    const plan = `e2e-plan-${randomUUID()}`;
    const put = async (path: string, fields: Record<string, unknown>) => {
      seeded.push(path);
      const r = await fetch(`${firestoreDocs}/${path}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', authorization: 'Bearer owner' },
        body: JSON.stringify({ fields }),
      });
      expect(r.ok, await r.clone().text()).toBe(true);
    };
    const s = (stringValue: string) => ({ stringValue });
    const n = (v: number) => ({ doubleValue: v });
    const geo = (latitude: number, longitude: number) => ({
      mapValue: { fields: { latitude: n(latitude), longitude: n(longitude) } },
    });
    await put(`driverJourneys/${ids.journey}`, {
      driverId: s(driver.uid),
      companyId: s(boss.companyId),
      status: s('MATCHING'),
      origin: geo(33.69, 73.03),
      destination: geo(33.74, 73.09),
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
