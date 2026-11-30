import { devices, expect, test, type Page } from '@playwright/test';
import {
  SCROLLS_SIDEWAYS,
  expectNoAccessibilityViolations,
  founderOnOverview,
  open,
  signIn,
} from './company-console-support';
import { createAccount, functionsUrl, signInIdToken, uniqueEmail } from './helpers';

// The company journey (apps/corporate, module A4b): an administrator creates the company, invites
// colleagues, approves a driver, changes settings and manages people, all in a real browser against
// the real console, functions and emulators. The employee app does not exist yet (module A5), so the
// employee's own steps (accepting an invitation, applying to drive) call the real functions directly,
// exactly as that app will. See docs/a4-company-dashboard-design.md.

test.use({ ...devices['Desktop Chrome'] });

let counter = 0;
const plate = () => `E2E-${Date.now() % 100000}-${counter++}`;

/** Calls a real function as a signed-in person, the way the employee app will. */
async function callAs(email: string, name: string, data: unknown = {}) {
  const idToken = await signInIdToken(email);
  const response = await fetch(`${functionsUrl}/${name}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${idToken}` },
    body: JSON.stringify({ data }),
  });
  const body = (await response.json()) as { result?: unknown; error?: { message: string } };
  expect(response.ok, JSON.stringify(body)).toBe(true);
  return body.result;
}

/** A verified account with no company yet, ready to be invited. */
async function newcomer(prefix: string, name: string) {
  const email = uniqueEmail(prefix);
  await createAccount(email, null, true, name);
  return email;
}

async function goTo(page: Page, item: string) {
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: item }).click();
  await expect(page.getByRole('heading', { level: 1, name: item })).toBeVisible();
}

/** Creates an invitation on the Invitations screen and returns its code. */
async function invite(page: Page, email: string, role: 'Employee' | 'Administrator' = 'Employee') {
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Role').selectOption({ label: role });
  await page.getByRole('button', { name: 'Create invitation' }).click();
  const code = page.getByTestId('invitation-code');
  await expect(code).toBeVisible();
  return (await code.textContent()) ?? '';
}

async function joinWithCode(email: string, name: string, code: string) {
  await callAs(email, 'acceptInvitation', { code, name });
}

const row = (page: Page, text: string) => page.getByRole('row').filter({ hasText: text });
const dialog = (page: Page) => page.getByRole('dialog');

test('the company journey: set up, invite, approve a driver, change settings, manage people', async ({
  page,
  context,
}) => {
  // One person's whole journey through seven stages, about a minute and a half on a fast machine,
  // so it gets more than the shared 90 seconds; a slower machine must not cut it off part-way.
  test.setTimeout(240_000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);

  // 1. The founder signs up, verifies and creates the company (the onboarding screens).
  const founderEmail = await founderOnOverview(page, 'Journey Ltd');
  await expect(page.getByTestId('company-name')).toHaveText('Journey Ltd');
  await expect(page.getByRole('heading', { name: 'Get started' })).toBeVisible();
  await expect(page.getByTestId('step-company')).toContainText('(done)');
  await expect(page.getByTestId('step-invite').getByRole('link')).toBeVisible();

  // 2. Two invitations from the Invitations screen. The code is shown once.
  const alice = await newcomer('journey-alice', 'Alice Employee');
  const bob = await newcomer('journey-bob', 'Bob Employee');
  await goTo(page, 'Invitations');
  await expect(page.getByText('No invitations yet')).toBeVisible();

  const aliceCode = await invite(page, alice);
  expect(aliceCode.length).toBeGreaterThan(10);
  await expect(page.getByText('This code is shown once.')).toBeVisible();
  await expect(page.getByTestId('invitation-message')).toContainText(
    'join Journey Ltd on RideMesh',
  );
  await expect(page.getByTestId('invitation-message')).toContainText(aliceCode);

  await page.getByRole('button', { name: 'Copy code' }).click();
  await expect(page.getByText('The code is copied.')).toBeVisible();
  expect(await page.evaluate<string>('navigator.clipboard.readText()')).toBe(aliceCode);
  await page.getByRole('button', { name: 'Copy message' }).click();
  expect(await page.evaluate<string>('navigator.clipboard.readText()')).toContain(aliceCode);

  // The same address cannot be invited twice while the first invitation is waiting.
  await page.getByLabel('Email address').fill(alice);
  await page.getByRole('button', { name: 'Create invitation' }).click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'already has a pending invitation' }),
  ).toBeVisible();

  await page.getByRole('button', { name: 'I have shared it' }).click();
  await expect(page.getByTestId('invitation-code')).toHaveCount(0);
  const bobCode = await invite(page, bob);
  await expect(row(page, alice)).toContainText('Pending');
  await expectNoAccessibilityViolations(page);

  // After a reload the codes are gone for good; only the list remains.
  await page.reload();
  await expect(row(page, bob)).toContainText('Pending');
  await expect(page.locator('body')).not.toContainText(aliceCode);
  await expect(page.locator('body')).not.toContainText(bobCode);
  await expect(page.getByTestId('invitation-code')).toHaveCount(0);

  // 3. Both colleagues join (through the real function), and appear in Employees.
  await joinWithCode(alice, 'Alice Employee', aliceCode);
  await joinWithCode(bob, 'Bob Employee', bobCode);
  await goTo(page, 'Employees');
  await expect(row(page, 'Alice Employee')).toContainText('Employee');
  await expect(row(page, 'Bob Employee')).toContainText('Employee');
  await expect(row(page, 'Fiona Founder')).toContainText('(you)');
  await expect(row(page, 'Fiona Founder')).toContainText('Administrator');
  await expectNoAccessibilityViolations(page);

  // The invitations are now accepted, and nothing is left to revoke.
  await goTo(page, 'Invitations');
  await expect(row(page, alice)).toContainText('Accepted');
  await expect(row(page, alice).getByRole('button')).toHaveCount(0);

  // A pending invitation can be revoked, after a confirmation that names it.
  const carol = await newcomer('journey-carol', 'Carol Employee');
  await invite(page, carol);
  await page.getByRole('button', { name: 'I have shared it' }).click();
  await page.getByRole('button', { name: `Revoke the invitation for ${carol}` }).click();
  await expect(dialog(page)).toContainText(carol);
  await dialog(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(row(page, carol)).toContainText('Pending');
  await page.getByRole('button', { name: `Revoke the invitation for ${carol}` }).click();
  await dialog(page).getByRole('button', { name: 'Revoke' }).click();
  await expect(row(page, carol)).toContainText('Revoked');

  // 4. Driver applications. Alice and the founder apply and add vehicles.
  await callAs(alice, 'applyToDrive');
  await callAs(alice, 'saveEmployeeVehicle', {
    type: 'CAR',
    make: 'Toyota',
    model: 'Corolla',
    plateNumber: plate(),
  });
  await callAs(founderEmail, 'applyToDrive');
  await callAs(founderEmail, 'saveEmployeeVehicle', {
    type: 'CAR',
    make: 'Honda',
    model: 'Civic',
    plateNumber: plate(),
  });

  await goTo(page, 'Driver applications');
  const aliceCard = page.getByRole('listitem', { name: 'Application from Alice Employee' });
  const founderCard = page.getByRole('listitem', { name: 'Application from Fiona Founder' });
  await expect(aliceCard).toContainText('Toyota Corolla');
  await expect(aliceCard).toContainText('Waiting for review');

  // An administrator cannot approve themselves, and is told why.
  await expect(
    founderCard.getByRole('button', { name: 'Approve Fiona Founder as a driver' }),
  ).toBeDisabled();
  await expect(founderCard).toContainText('You cannot approve your own application');
  await expectNoAccessibilityViolations(page);

  // A rejection needs a reason.
  await aliceCard.getByRole('button', { name: 'Reject the vehicle of Alice Employee' }).click();
  await expect(dialog(page)).toContainText('Alice Employee');
  await expect(dialog(page).getByRole('button', { name: 'Reject' })).toBeDisabled();
  await expectNoAccessibilityViolations(page);
  await dialog(page).getByLabel('Reason').fill('The plate is unreadable');
  await dialog(page).getByRole('button', { name: 'Reject' }).click();
  await expect(aliceCard).toContainText('Rejected');
  await expect(aliceCard).toContainText('Reason: The plate is unreadable');

  // Alice fixes it and asks again; the administrator approves.
  await callAs(alice, 'requestEmployeeDriverReview', { target: 'VEHICLE' });
  await page.reload();
  await page.getByRole('button', { name: 'Approve Alice Employee as a driver' }).click();
  await expect(aliceCard).toHaveCount(0);
  await expect(founderCard).toBeVisible();

  // The overview moved with it, and the checklist is done.
  await goTo(page, 'Overview');
  await expect(page.getByTestId('tile-approvedDrivers')).toContainText('1');
  await expect(page.getByTestId('tile-employees')).toContainText('3');
  await expect(page.getByTestId('tile-driverApplications')).toContainText('1');
  await expect(page.getByRole('heading', { name: 'Get started' })).toHaveCount(0);
  await page.getByTestId('tile-employees').getByRole('link', { name: 'Employees' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Employees' })).toBeVisible();
  await expect(row(page, 'Alice Employee')).toContainText('Approved driver');

  // 5. Settings.
  await goTo(page, 'Settings');
  const windowField = page.getByLabel('Minutes a driver has to decline a match');
  await expect(page.getByLabel('Company name')).toHaveValue('Journey Ltd');
  await expect(windowField).toHaveValue('5');
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeDisabled();

  await windowField.fill('31');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Enter a whole number of minutes from 0 to 30.')).toBeVisible();

  await windowField.fill('12');
  await expect(page.getByText('A driver has 12 minutes to decline a match.')).toBeVisible();
  await page.getByLabel('Company name').fill('Journey Limited');
  await expectNoAccessibilityViolations(page);
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Your settings are saved.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeDisabled();

  await page.reload();
  await expect(page.getByLabel('Company name')).toHaveValue('Journey Limited');
  await expect(windowField).toHaveValue('12');
  await windowField.fill('0');
  await expect(page.getByText('A match is final at once')).toBeVisible();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Your settings are saved.')).toBeVisible();
  await goTo(page, 'Overview');
  await expect(page.getByTestId('company-name')).toHaveText('Journey Limited');

  // 6. People. Revoke driving, promote, remove, and the last-administrator rule.
  await goTo(page, 'Employees');
  await page.getByRole('button', { name: 'Revoke driving for Alice Employee' }).click();
  await expect(dialog(page).getByRole('button', { name: 'Revoke driving' })).toBeDisabled();
  await dialog(page).getByLabel('Reason').fill('Changed role');
  await dialog(page).getByRole('button', { name: 'Revoke driving' }).click();
  await expect(row(page, 'Alice Employee')).toContainText('Not a driver');

  await page.getByRole('button', { name: 'Make Bob Employee an administrator' }).click();
  await expect(dialog(page)).toContainText('Bob Employee');
  await dialog(page).getByRole('button', { name: 'Make administrator' }).click();
  await expect(row(page, 'Bob Employee')).toContainText('Administrator');

  // Removing someone asks first, and cancelling changes nothing.
  await page.getByRole('button', { name: 'Remove Alice Employee' }).click();
  await expect(dialog(page)).toContainText('Remove Alice Employee from the company?');
  await expectNoAccessibilityViolations(page);
  await dialog(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(row(page, 'Alice Employee')).toContainText('Employee');
  await page.getByRole('button', { name: 'Remove Alice Employee' }).click();
  await dialog(page).getByRole('button', { name: 'Remove' }).click();
  await expect(row(page, 'Alice Employee')).toContainText('Removed');
  await expect(row(page, 'Alice Employee').getByRole('button')).toHaveCount(0);

  // With Bob an administrator the founder could step down, but once Bob is an employee again the
  // founder is the last administrator and cannot.
  await page.getByRole('button', { name: 'Make Bob Employee an ordinary employee' }).click();
  await dialog(page).getByRole('button', { name: 'Make employee' }).click();
  await expect(row(page, 'Bob Employee')).toContainText('Employee');

  await page.getByRole('button', { name: 'Make Fiona Founder an ordinary employee' }).click();
  await expect(dialog(page)).toContainText('yourself');
  await dialog(page).getByRole('button', { name: 'Make employee' }).click();
  await expect(dialog(page).getByRole('alert')).toContainText(
    'A company needs at least one administrator.',
  );
  // The words are the server's own; the status the Firebase client adds is not shown.
  await expect(dialog(page).getByRole('alert')).not.toContainText(/\[\d{3}\]/);
  await dialog(page).getByRole('button', { name: 'Cancel' }).click();

  await page.getByRole('button', { name: 'Remove Fiona Founder' }).click();
  await dialog(page).getByRole('button', { name: 'Remove' }).click();
  await expect(dialog(page).getByRole('alert')).toContainText(
    'A company needs at least one administrator.',
  );
  await dialog(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(row(page, 'Fiona Founder')).toContainText('Administrator');

  // 7. Signing out and in again finds everything as it was left.
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'RideMesh Company' })).toBeVisible();
  await signIn(page, founderEmail);
  await goTo(page, 'Employees');
  await expect(row(page, 'Alice Employee')).toContainText('Removed');
  await expect(row(page, 'Bob Employee')).toContainText('Employee');
  await goTo(page, 'Overview');
  await expect(page.getByTestId('tile-employees')).toContainText('2');
});

test('a removed employee is refused by the server straight away', async ({ page }) => {
  await founderOnOverview(page, 'Removal Ltd');
  const dave = await newcomer('journey-dave', 'Dave Employee');
  await goTo(page, 'Invitations');
  const code = await invite(page, dave);
  await joinWithCode(dave, 'Dave Employee', code);

  await goTo(page, 'Employees');
  await page.getByRole('button', { name: 'Remove Dave Employee' }).click();
  await dialog(page).getByRole('button', { name: 'Remove' }).click();
  await expect(row(page, 'Dave Employee')).toContainText('Removed');

  // Dave, now removed, is refused by the server.
  const idToken = await signInIdToken(dave);
  const response = await fetch(`${functionsUrl}/getCompanyOverview`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${idToken}` },
    body: JSON.stringify({ data: {} }),
  });
  expect(response.ok).toBe(false);
});

test('an administrator who steps down loses the console at once', async ({ page }) => {
  await founderOnOverview(page, 'Stepdown Ltd');
  const sam = await newcomer('journey-sam', 'Sam Second');
  await goTo(page, 'Invitations');
  const code = await invite(page, sam, 'Administrator');
  await expect(page.getByTestId('invitation-message')).toContainText('as an administrator');
  await joinWithCode(sam, 'Sam Second', code);

  await goTo(page, 'Employees');
  await expect(row(page, 'Sam Second')).toContainText('Administrator');
  await page.getByRole('button', { name: 'Make Fiona Founder an ordinary employee' }).click();
  await dialog(page).getByRole('button', { name: 'Make employee' }).click();

  // Their token is refreshed, so the console is no longer theirs to use.
  await expect(page.getByRole('heading', { name: 'Not available' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Employees' })).toHaveCount(0);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('every screen fits, the menu reaches each one, and a code can be copied', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await founderOnOverview(page, 'Phone Journey Ltd');
    const sideways = () => page.evaluate<boolean>(SCROLLS_SIDEWAYS);

    for (const screen of ['Employees', 'Invitations', 'Driver applications', 'Settings']) {
      await page.getByRole('button', { name: 'Open menu' }).click();
      await page
        .getByRole('navigation', { name: 'Primary' })
        .getByRole('link', { name: screen })
        .click();
      await expect(page.getByRole('heading', { level: 1, name: screen })).toBeVisible();
      expect(await sideways(), screen).toBe(false);
    }

    await page.getByRole('button', { name: 'Open menu' }).click();
    await page
      .getByRole('navigation', { name: 'Primary' })
      .getByRole('link', { name: 'Invitations' })
      .click();
    const colleague = await newcomer('journey-phone', 'Phone Colleague');
    const code = await invite(page, colleague);
    await page.getByRole('button', { name: 'Copy code' }).click();
    await expect(page.getByText('The code is copied.')).toBeVisible();
    expect(await page.evaluate<string>('navigator.clipboard.readText()')).toBe(code);
    expect(await sideways()).toBe(false);

    // A wide table scrolls inside its own box, never the page.
    await expect(row(page, colleague)).toBeVisible();
    expect(await sideways()).toBe(false);
  });
});

test('the screens can be reached and used with the keyboard alone', async ({ page }) => {
  await founderOnOverview(page, 'Keyboard Ltd');
  await open(page, '/settings');
  await expect(page.getByLabel('Company name')).toHaveValue('Keyboard Ltd');

  await page.getByLabel('Company name').focus();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('Keyboard Limited');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Control+A');
  await page.keyboard.type('7');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Your settings are saved.')).toBeVisible();

  // A dialog traps focus and closes with Escape.
  await open(page, '/employees');
  await page.getByRole('button', { name: 'Remove Fiona Founder' }).focus();
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);

  // Signed-in pages are unreachable once signed out.
  await page.getByRole('button', { name: 'Sign out' }).click();
  await open(page, '/settings');
  await expect(page.getByRole('heading', { name: 'RideMesh Company' })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/sign-in');
});
