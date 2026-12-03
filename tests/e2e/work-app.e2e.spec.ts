import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { TEST_PORTS } from '../test-ports';
import {
  callAs,
  clickVerificationLink,
  expectNoAccessibilityViolations,
  setClaims,
} from './company-console-support';
import { PASSWORD, PLACES, createAccount, firestoreDocs, mockPlaces, uniqueEmail } from './helpers';
import { watchMap } from './map-helpers';
import {
  cancelRequest,
  chooseDestination,
  choosePickup,
  confirm,
  requestRide,
  requestedCard,
  reviewCard,
  tripsOf,
} from './trip-helpers';

// The employee app (apps/employee, module A5a): a person is invited by their company, creates an
// account, joins with the code, asks for a ride, reads their updates and manages their profile, in the
// real Expo web build against the real functions, rules and emulators. The company and its
// invitations are set up through the real functions, because the company console has its own journey.
// See docs/a5-employee-app-design.md.

// File name: "work-" (the app is "RideMesh Work") also keeps this spec after the passenger and driver ones, which
// Playwright runs in alphabetical order. The existing passenger spec `estimate.e2e.spec.ts` assumes no
// ride request has been made yet in the run (it looks for a trip still labelled "Requested", which only
// holds while the matching trigger is cold), and a spec that makes one before it breaks that assumption.
// The assumption is the passenger spec's; it is reported rather than edited here.

const APP_URL = `http://localhost:${TEST_PORTS.employee}`;
const APP_NAME = 'RideMesh Work';
const REFUSAL = 'This account cannot be used in this app.';
const INVALID = 'This invitation is not valid or has expired.';
const { office, station } = PLACES;

test.use({ locale: 'en-GB', timezoneId: 'Europe/London' });

/** A company with its first administrator, set up through the real functions. */
async function company(name: string) {
  const email = uniqueEmail('emp-founder');
  await createAccount(email, null, true, 'Fiona Founder');
  const created = (await callAs(email, 'createCompany', { name, ownerName: 'Fiona Founder' })) as {
    companyId: string;
  };
  return { email, companyId: created.companyId };
}

/** An invitation for a new person, the way the administrator's console creates one. */
async function invitation(boss: { email: string }, email: string) {
  const result = (await callAs(boss.email, 'inviteEmployee', {
    email,
    companyRole: 'EMPLOYEE',
  })) as { code: string };
  return result.code;
}

/** An employee who has already joined, set up through the real functions. */
async function joinedEmployee(boss: { email: string }, prefix: string, name = 'Eve Employee') {
  const email = uniqueEmail(prefix);
  const uid = await createAccount(email, null, true, name);
  await callAs(email, 'acceptInvitation', { code: await invitation(boss, email), name });
  return { email, uid, name };
}

/**
 * Opens the app and waits until React has taken it over, so nothing typed or clicked is lost while
 * the development server is still compiling.
 */
async function openApp(page: Page) {
  await page.goto(APP_URL);
  await expect(page.getByRole('heading', { name: APP_NAME })).toBeVisible();
}

async function signInInApp(page: Page, email: string, password = PASSWORD) {
  await openApp(page);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

async function signedInEmployee(page: Page, boss: { email: string }, prefix: string) {
  const employee = await joinedEmployee(boss, prefix);
  await signInInApp(page, employee.email);
  await expect(page.getByRole('tab', { name: 'Ride' })).toBeVisible();
  return employee;
}

async function seedNotice(recipientId: string, type: string, message: string, ageMs: number) {
  const response = await fetch(`${firestoreDocs}/notifications`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer owner' },
    body: JSON.stringify({
      fields: {
        recipientId: { stringValue: recipientId },
        type: { stringValue: type },
        message: { stringValue: message },
        relatedEntity: { stringValue: 'tripRequests/seeded' },
        read: { booleanValue: false },
        createdAt: { timestampValue: new Date(Date.now() - ageMs).toISOString() },
      },
    }),
  });
  expect(response.ok).toBe(true);
}

test.describe('joining a company', () => {
  test('creates an account, verifies it, joins with the code and lands on the Ride tab', async ({
    page,
  }) => {
    const boss = await company('Work Ltd');
    const email = uniqueEmail('emp-join');
    const code = await invitation(boss, email);

    await openApp(page);
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
    await page.getByLabel('Full name').fill('Nia Newcomer');
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.getByLabel('Confirm password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Create account' }).click();

    // Not verified yet: only the verification screen is available.
    await expect(page.getByRole('heading', { name: 'Verify your email' })).toBeVisible();
    await clickVerificationLink(email);
    await page.getByRole('button', { name: 'I have verified my email' }).click();

    // Verified, but not in a company yet.
    await expect(page.getByRole('heading', { name: 'Join your company' })).toBeVisible();
    await expect(page.getByLabel('Full name')).toHaveValue('Nia Newcomer');
    await page.getByRole('button', { name: 'Join company' }).click();
    await expect(page.getByText('Enter the invitation code you were sent.')).toBeVisible();

    // A wrong code is refused in the server's own words, and nothing is joined.
    await page.getByLabel('Invitation code').fill('not-a-real-code');
    await page.getByRole('button', { name: 'Join company' }).click();
    await expect(page.getByText(INVALID)).toBeVisible();
    await expect(page.getByText(/\[\d{3}\]/)).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Join your company' })).toBeVisible();

    await page.getByLabel('Invitation code').fill(code);
    await page.getByLabel('Phone number (optional)').fill('+44 20 7946 0958');
    await page.getByRole('button', { name: 'Join company' }).click();
    await expect(page.getByRole('tab', { name: 'Ride' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Where are you going?' })).toBeVisible();

    // The company and the person are what the invitation said.
    await page.getByRole('tab', { name: 'Profile' }).click();
    await expect(page.getByText('Company: Work Ltd')).toBeVisible();
    await expect(page.getByLabel('Phone number (optional)')).toHaveValue('+44 20 7946 0958');
  });

  test('refuses an invitation that is for someone else, and one that was already used', async ({
    page,
  }) => {
    const boss = await company('Private Ltd');
    const mine = uniqueEmail('emp-mine');
    const theirs = uniqueEmail('emp-theirs');
    await createAccount(mine, null, true, 'Mia Mine');
    const theirCode = await invitation(boss, theirs);

    await signInInApp(page, mine);
    await expect(page.getByRole('heading', { name: 'Join your company' })).toBeVisible();
    await page.getByLabel('Invitation code').fill(theirCode);
    await page.getByRole('button', { name: 'Join company' }).click();
    await expect(
      page.getByText('This invitation was sent to a different email address.'),
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Join your company' })).toBeVisible();

    // The right person uses it; afterwards it is no use to anyone.
    await createAccount(theirs, null, true, 'Tom Theirs');
    await callAs(theirs, 'acceptInvitation', { code: theirCode, name: 'Tom Theirs' });
    await page.getByLabel('Invitation code').fill(theirCode);
    await page.getByRole('button', { name: 'Join company' }).click();
    await expect(page.getByText(INVALID)).toBeVisible();
  });
});

test.describe('everyone else is turned away', () => {
  for (const role of ['PASSENGER', 'DRIVER', 'ADMIN']) {
    test(`refuses ${role.toLowerCase()} accounts at sign-in`, async ({ page }) => {
      const email = uniqueEmail('emp-refused');
      await createAccount(email, role, true, 'Someone Else');
      await signInInApp(page, email);
      await expect(page.getByText(REFUSAL)).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
      await expect(page.getByRole('tab', { name: 'Ride' })).toHaveCount(0);
    });
  }

  test('does not let a passenger sign up with their email, and does not touch their account', async ({
    page,
  }) => {
    const email = uniqueEmail('emp-taken');
    await createAccount(email, 'PASSENGER', true, 'Pat Passenger');
    await openApp(page);
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.getByLabel('Full name').fill('Pat Passenger');
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.getByLabel('Confirm password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(
      page.getByText('An account with this email address already exists.'),
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Verify your email' })).toHaveCount(0);
  });

  test('turns away an account that is given another role while it is still signing up', async ({
    page,
  }) => {
    const email = uniqueEmail('emp-late-role');
    await openApp(page);
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.getByLabel('Full name').fill('Lena Late');
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.getByLabel('Confirm password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByRole('heading', { name: 'Verify your email' })).toBeVisible();

    // Elsewhere the account becomes a passenger, then its email is verified.
    await setClaims(email, { role: 'PASSENGER' });
    await clickVerificationLink(email);
    await page.getByRole('button', { name: 'I have verified my email' }).click();

    await expect(page.getByRole('heading', { name: 'Not available' })).toBeVisible();
    await expect(page.getByText(REFUSAL, { exact: false })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Join your company' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByRole('heading', { name: APP_NAME })).toBeVisible();
  });

  test('explains mistakes next to the fields before sending anything', async ({ page }) => {
    await openApp(page);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByText('Enter a valid email address.')).toBeVisible();
    await expect(page.getByText('Enter your password.')).toBeVisible();
  });
});

test.describe('asking for a ride', () => {
  test('requests a ride, sees it searching, and cancels it; the ride is the company’s and has no fare', async ({
    page,
  }) => {
    const boss = await company('Rides Ltd');
    await mockPlaces(page);
    await watchMap(page);
    const employee = await signedInEmployee(page, boss, 'emp-ride');

    await chooseDestination(page, 'canary', office.text);
    await choosePickup(page, 'temple', station.text);
    await requestRide(page).click();
    await expect(reviewCard(page)).toBeVisible();
    await expect(page.getByText(/fare|price|£|€|\$/i)).toHaveCount(0);
    await confirm(page).click();
    await expect(requestedCard(page)).toBeVisible();

    // Stored for the employee, and stamped with their company and no one else's.
    const [trip, ...others] = await tripsOf(employee.uid);
    expect(others).toEqual([]);
    expect(trip?.fields.companyId?.stringValue).toBe(boss.companyId);
    expect(trip?.fields.passengerId?.stringValue).toBe(employee.uid);

    await page.getByRole('tab', { name: 'Trips' }).click();
    await expect(page.getByText(`From ${station.address}`)).toBeVisible();

    await page.getByRole('tab', { name: 'Ride' }).click();
    await cancelRequest(page).click();
    await page.getByRole('button', { name: 'Yes, cancel it', exact: true }).click();
    await expect(requestedCard(page)).toHaveCount(0);
    await expect(requestRide(page)).toBeEnabled();
    const [cancelled] = await tripsOf(employee.uid);
    expect(cancelled?.fields.status?.stringValue).toBe('CANCELLED');
  });
});

test.describe('updates', () => {
  test('lists the notices newest first, counts the new ones, and remembers what was seen', async ({
    page,
  }) => {
    const boss = await company('Updates Ltd');
    const employee = await signedInEmployee(page, boss, 'emp-updates');

    // Nothing yet.
    await page.getByRole('tab', { name: 'Updates' }).click();
    await expect(page.getByRole('heading', { name: 'Updates', exact: true })).toBeVisible();
    await expect(page.getByText('No updates yet.')).toBeVisible();
    await page.getByRole('tab', { name: 'Ride' }).click();

    const MIN = 60_000;
    await seedNotice(employee.uid, 'DRIVER_DELAYED', 'Your driver is running late.', 90 * MIN);
    await seedNotice(
      employee.uid,
      'RELEASED_TO_SEARCHING',
      'We are looking for a new match for you.',
      5 * MIN,
    );
    await seedNotice(
      employee.uid,
      'MATCHED_INTO_SHARED_RIDE',
      'You have been matched.',
      30 * 60 * MIN,
    );

    // The tab says how many are new, as it happens.
    await expect(page.getByRole('tab', { name: 'Updates, 3 new' })).toBeVisible();
    await page.getByRole('tab', { name: 'Updates, 3 new' }).click();

    const cards = page.getByLabel(/^New: /);
    await expect(cards).toHaveCount(3);
    await expect(cards.nth(0)).toContainText('Finding a new driver');
    await expect(cards.nth(0)).toContainText(/[56] minutes ago/);
    await expect(cards.nth(1)).toContainText('Driver delayed');
    await expect(cards.nth(1)).toContainText('1 hour ago');
    await expect(cards.nth(2)).toContainText('Ride matched');
    await expectNoAccessibilityViolations(page);

    // Having looked, they are no longer counted.
    await page.getByRole('tab', { name: 'Ride' }).click();
    await expect(page.getByRole('tab', { name: 'Updates', exact: true })).toBeVisible();
    await page.getByRole('tab', { name: 'Updates', exact: true }).click();
    await expect(page.getByLabel(/^New: /)).toHaveCount(0);
    await expect(page.getByText('We are looking for a new match for you.')).toBeVisible();

    // That is remembered on the device, and a later notice is counted again.
    await page.reload();
    await page.getByRole('tab', { name: 'Updates', exact: true }).click();
    await expect(page.getByText('You have been matched.')).toBeVisible();
    await expect(page.getByLabel(/^New: /)).toHaveCount(0);
    await page.getByRole('tab', { name: 'Ride' }).click();
    await seedNotice(employee.uid, 'ROUTE_UPDATED_AFTER_DELAY', 'Your route was updated.', 1_000);
    await expect(page.getByRole('tab', { name: 'Updates, 1 new' })).toBeVisible();
  });

  test('shows only the person’s own notices', async ({ page }) => {
    const boss = await company('Private Updates Ltd');
    const mine = await signedInEmployee(page, boss, 'emp-updates-mine');
    const other = await joinedEmployee(boss, 'emp-updates-other');
    await seedNotice(mine.uid, 'DRIVER_DELAYED', 'This one is mine.', 60_000);
    await seedNotice(other.uid, 'DRIVER_DELAYED', 'This one belongs to a colleague.', 60_000);

    await page.getByRole('tab', { name: /^Updates/ }).click();
    await expect(page.getByText('This one is mine.')).toBeVisible();
    await expect(page.getByText('This one belongs to a colleague.')).toHaveCount(0);
  });
});

test.describe('profile and data', () => {
  test('edits the name and phone, downloads the data, and signs out and in again', async ({
    page,
  }) => {
    const boss = await company('Profile Ltd');
    const employee = await signedInEmployee(page, boss, 'emp-profile');
    await page.getByRole('tab', { name: 'Profile' }).click();
    await expect(page.getByText('Company: Profile Ltd')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save changes' })).toBeDisabled();

    await page.getByLabel('Full name').fill('Eve Renamed');
    await page.getByLabel('Phone number (optional)').fill('not a phone');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Enter a valid phone number, or leave it empty.')).toBeVisible();
    await page.getByLabel('Phone number (optional)').fill('+44 20 7946 0958');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Your details have been saved.')).toBeVisible();
    await expectNoAccessibilityViolations(page);

    const downloading = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download my data', exact: true }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(/^ridemesh-my-data-\d{4}-\d{2}-\d{2}\.json$/);
    const data = JSON.parse(await readFile(await download.path(), 'utf-8')) as {
      profile: { name: string; email: string; phone: string };
      company: { name: string; companyRole: string };
    };
    expect(data.profile).toMatchObject({
      name: 'Eve Renamed',
      email: employee.email,
      phone: '+44 20 7946 0958',
    });
    expect(data.company).toMatchObject({ name: 'Profile Ltd', companyRole: 'EMPLOYEE' });

    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.getByRole('button', { name: 'Yes, sign out' }).click();
    await expect(page.getByRole('heading', { name: APP_NAME })).toBeVisible();
    await signInInApp(page, employee.email);
    await page.getByRole('tab', { name: 'Profile' }).click();
    await expect(page.getByLabel('Full name')).toHaveValue('Eve Renamed');
  });

  test('deletes the account after the two confirmations, and the sign-in no longer works', async ({
    page,
  }) => {
    const boss = await company('Deletion Ltd');
    const employee = await signedInEmployee(page, boss, 'emp-delete');
    await page.getByRole('tab', { name: 'Profile' }).click();

    await page.getByRole('button', { name: 'Delete my account', exact: true }).click();
    await expect(page.getByText('Your company keeps a record of your membership')).toBeVisible();
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Permanently delete my account' }),
    ).toBeDisabled();
    await page.getByLabel('Type DELETE to confirm').fill('delete');
    await expect(
      page.getByRole('button', { name: 'Permanently delete my account' }),
    ).toBeDisabled();
    await page.getByLabel('Type DELETE to confirm').fill('DELETE');
    await page.getByRole('button', { name: 'Permanently delete my account' }).click();

    await expect(page.getByRole('heading', { name: APP_NAME })).toBeVisible();
    await signInInApp(page, employee.email);
    await expect(page.getByText('Incorrect email or password.')).toBeVisible();
  });

  test('says what is in the way when deletion is refused', async ({ page }) => {
    // The only administrator of a company that still has other members cannot leave it without a head.
    const boss = await company('Orphan Ltd');
    await joinedEmployee(boss, 'emp-orphan-worker');
    await signInInApp(page, boss.email);
    await expect(page.getByRole('tab', { name: 'Ride' })).toBeVisible();
    await page.getByRole('tab', { name: 'Profile' }).click();
    await page.getByRole('button', { name: 'Delete my account', exact: true }).click();
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByLabel('Type DELETE to confirm').fill('DELETE');
    await page.getByRole('button', { name: 'Permanently delete my account' }).click();
    await expect(
      page.getByText(
        'You are the last administrator of your company. Make someone else an administrator first.',
      ),
    ).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Profile' })).toBeVisible();
  });
});

test.describe('being removed, and the keyboard', () => {
  test('a removed employee signs in again and finds they are no longer in a company', async ({
    page,
  }) => {
    const boss = await company('Removal Ltd');
    const employee = await joinedEmployee(boss, 'emp-removed');
    await callAs(boss.email, 'removeEmployee', { uid: employee.uid });

    await signInInApp(page, employee.email);
    await expect(page.getByRole('heading', { name: 'Join your company' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Ride' })).toHaveCount(0);
  });

  test('the sign-in form can be completed with the keyboard alone', async ({ page }) => {
    const boss = await company('Keyboard Ltd');
    const employee = await joinedEmployee(boss, 'emp-keyboard');
    await openApp(page);
    await page.getByRole('button', { name: 'Sign in', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
    await page.getByLabel('Email', { exact: true }).focus();
    await page.keyboard.type(employee.email);
    await page.keyboard.press('Tab');
    await page.keyboard.type(PASSWORD);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('tab', { name: 'Ride' })).toBeVisible();
  });
});

test.describe('accessibility', () => {
  test('the signed-out and joining screens have no automatically detectable problems', async ({
    page,
  }) => {
    await openApp(page);
    await expectNoAccessibilityViolations(page);

    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
    await expectNoAccessibilityViolations(page);
    await page.goBack();

    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
    await expectNoAccessibilityViolations(page);

    const email = uniqueEmail('emp-axe-join');
    await createAccount(email, null, true, 'Axel Axe');
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Join your company' })).toBeVisible();
    await expectNoAccessibilityViolations(page);
  });
});
