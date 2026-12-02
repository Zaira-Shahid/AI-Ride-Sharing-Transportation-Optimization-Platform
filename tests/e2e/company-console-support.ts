import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { TEST_PORTS } from '../test-ports';
import {
  PASSWORD,
  apiKey,
  authEmulator,
  createAccount,
  functionsUrl,
  projectId,
  signInIdToken,
  uniqueEmail,
} from './helpers';

// What the company console's browser specs share (modules A4a and A4b): opening a page once React has
// taken it over, signing up and in, the verification link, and the accessibility scan.

export const CONSOLE_URL = `http://localhost:${TEST_PORTS.corporate}`;
export const REFUSAL = 'This account cannot use the company console.';

/** The most recent verification code the Auth emulator issued for an address. */
export async function verificationCodeFor(email: string) {
  const response = await fetch(`${authEmulator}/emulator/v1/projects/${projectId}/oobCodes`);
  const { oobCodes } = (await response.json()) as {
    oobCodes: { email: string; oobCode: string; requestType: string }[];
  };
  return oobCodes
    .filter((entry) => entry.email === email && entry.requestType === 'VERIFY_EMAIL')
    .at(-1)?.oobCode;
}

/** What opening the link in the verification email does. */
export async function clickVerificationLink(email: string) {
  await expect.poll(() => verificationCodeFor(email)).toBeTruthy();
  const response = await fetch(
    `${authEmulator}/identitytoolkit.googleapis.com/v1/accounts:update?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ oobCode: await verificationCodeFor(email) }),
    },
  );
  expect(response.ok).toBe(true);
}

/** Gives an existing account company claims, the way the server does, without going through the console. */
export async function setClaims(email: string, claims: Record<string, string>) {
  const lookup = await fetch(
    `${authEmulator}/identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts:lookup`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer owner' },
      body: JSON.stringify({ email: [email] }),
    },
  );
  const { users } = (await lookup.json()) as { users: { localId: string }[] };
  const update = await fetch(
    `${authEmulator}/identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts:update`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer owner' },
      body: JSON.stringify({
        localId: users[0]!.localId,
        customAttributes: JSON.stringify(claims),
      }),
    },
  );
  expect(update.ok).toBe(true);
}

// Written as text because the browser's own objects are not part of this project's type libraries.
const HYDRATED = `[...document.querySelectorAll('button, input')].some((element) =>
  Object.keys(element).some((key) => key.startsWith('__reactFiber')))`;
export const SCROLLS_SIDEWAYS =
  'document.documentElement.scrollWidth > document.documentElement.clientWidth';

/**
 * Opens a page and waits until React has taken it over. The development server compiles a page the
 * first time it is asked for, and anything typed or clicked before that is lost (a click even submits
 * the form the old-fashioned way), so a test waits instead of racing it.
 */
export async function open(page: Page, path: string) {
  await page.goto(`${CONSOLE_URL}${path}`);
  await page.waitForFunction(HYDRATED);
}

export async function signUp(page: Page, name: string, email: string) {
  await open(page, '/sign-up');
  await page.getByLabel('Your full name').fill(name);
  await page.getByLabel('Work email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Confirm password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
}

export async function signIn(page: Page, email: string) {
  await open(page, '/sign-in');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

/** A verified administrator with a company, ready on the overview. */
export async function founderOnOverview(page: Page, companyName: string) {
  const email = uniqueEmail('console-founder');
  await signUp(page, 'Fiona Founder', email);
  await expect(page.getByRole('heading', { name: 'Verify your email' })).toBeVisible();
  await clickVerificationLink(email);
  await page.getByRole('button', { name: 'I have verified my email' }).click();
  await expect(page.getByRole('heading', { name: 'Create your company' })).toBeVisible();
  await page.getByLabel('Company name').fill(companyName);
  await page.getByRole('button', { name: 'Create company' }).click();
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
  return email;
}

export async function expectNoAccessibilityViolations(
  page: Page,
  options: { disableRules?: string[] } = {},
) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa'])
    .disableRules(options.disableRules ?? [])
    .analyze();
  expect(
    results.violations.map(
      (violation) =>
        `${violation.id}: ${violation.help} (${violation.nodes.map((node) => node.target.join(' ')).join('; ')})`,
    ),
    'accessibility violations',
  ).toEqual([]);
}

/**
 * Calls a real function as a signed-in person, the way the apps do. The Functions emulator can still
 * be loading its functions when the first test of a run starts (it answers with plain text then), so
 * a reply that is not JSON is retried for up to half a minute.
 */
export async function callAs(email: string, name: string, data: unknown = {}) {
  const idToken = await signInIdToken(email);
  for (let attempt = 0; ; attempt += 1) {
    const response = await fetch(`${functionsUrl}/${name}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${idToken}` },
      body: JSON.stringify({ data }),
    });
    const text = await response.text();
    let body: { result?: unknown; error?: { message: string } };
    try {
      body = JSON.parse(text) as typeof body;
    } catch {
      if (attempt >= 30) throw new Error(`${name} did not answer with JSON: ${text.slice(0, 200)}`);
      await new Promise((resolve) => setTimeout(resolve, 1_000));
      continue;
    }
    expect(response.ok, text).toBe(true);
    return body.result;
  }
}

/** A verified account with no company yet, ready to be invited. */
export async function newcomer(prefix: string, name: string) {
  const email = uniqueEmail(prefix);
  await createAccount(email, null, true, name);
  return email;
}
