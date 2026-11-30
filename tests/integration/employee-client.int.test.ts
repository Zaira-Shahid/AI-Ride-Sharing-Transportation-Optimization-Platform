import { Timestamp } from 'firebase-admin/firestore';
import { collection, getDocs } from 'firebase/firestore';
import { describe, expect, it } from 'vitest';
import { AuthFlowError, describeAuthError } from '../../packages/firebase/src/auth-errors';
import {
  EMPLOYEE_APP_REFUSAL,
  joinCompany,
  readMyCompanyName,
  registerEmployeeAccount,
  signInEmployee,
  subscribeToNotices,
  type NoticeRow,
} from '../../packages/firebase/src/employee';
import { PASSWORD, admin, createClient, uniqueEmail } from './support';
import { account, founder, firestore, invite } from './company-support';

// Module A5a: the employee app's client wrappers (@ridemesh/firebase/employee) against the real
// functions, rules and emulators. The screens call exactly these.

async function refusal(work: Promise<unknown>) {
  const error = await work.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(AuthFlowError);
  return error as AuthFlowError;
}

const INVALID = 'This invitation is not valid or has expired.';

/** A verified account with no role, as a wrapper would create it, then given `claims` by the server. */
async function accountWith(prefix: string, claims: Record<string, string> | null) {
  const acc = await account(prefix);
  if (claims) {
    await admin().auth.setCustomUserClaims(acc.uid, claims);
    await acc.user.getIdToken(true);
  }
  return acc;
}

describe('registerEmployeeAccount', () => {
  it('creates an account with no role, a display name, and sends the verification email', async () => {
    const client = createClient();
    const email = uniqueEmail('emp-register');
    const outcome = await registerEmployeeAccount(client, {
      name: 'Eve Employee',
      email,
      password: PASSWORD,
      confirmPassword: PASSWORD,
    });
    expect(outcome).toEqual({ emailVerified: false, verificationEmailSent: true });

    const user = client.auth.currentUser!;
    expect(user.displayName).toBe('Eve Employee');
    const record = await admin().auth.getUser(user.uid);
    expect(record.customClaims?.role).toBeUndefined();
    expect(record.emailVerified).toBe(false);
  });

  it('picks up an unfinished sign-up with the same password', async () => {
    const email = uniqueEmail('emp-resume');
    const values = { name: 'Rex', email, password: PASSWORD, confirmPassword: PASSWORD };
    await registerEmployeeAccount(createClient(), values);
    const again = createClient();
    await expect(registerEmployeeAccount(again, values)).resolves.toMatchObject({
      verificationEmailSent: true,
    });
    expect(again.auth.currentUser?.email).toBe(email);
  });

  it.each([
    ['a passenger', { role: 'PASSENGER' }],
    ['a driver', { role: 'DRIVER' }],
    ['platform staff', { role: 'ADMIN' }],
  ])(
    'does not touch an existing account that belongs to %s, and signs it out',
    async (_who, claims) => {
      const existing = await accountWith('emp-taken', claims);
      const client = createClient();
      const error = await refusal(
        registerEmployeeAccount(client, {
          name: 'Someone',
          email: existing.email,
          password: PASSWORD,
          confirmPassword: PASSWORD,
        }),
      );
      expect(error.kind).toBe('email-in-use');
      expect(client.auth.currentUser).toBeNull();
      expect((await admin().auth.getUser(existing.uid)).customClaims).toEqual(claims);
    },
  );

  it('refuses a mistyped form before sending anything', async () => {
    const client = createClient();
    const error = await refusal(
      registerEmployeeAccount(client, {
        name: '',
        email: 'nope',
        password: 'short',
        confirmPassword: 'other',
      }),
    );
    expect(error.kind).toBe('validation');
    expect(client.auth.currentUser).toBeNull();
  });
});

describe('signInEmployee', () => {
  it('lets in an account with no role, a company member and a company administrator', async () => {
    const roleless = await accountWith('emp-in-none', null);
    const boss = await founder('emp-in-admin');
    for (const who of [roleless, boss]) {
      const client = createClient();
      await expect(
        signInEmployee(client, { email: who.email, password: PASSWORD }),
      ).resolves.toMatchObject({ access: who === roleless ? 'joining' : 'employee' });
      expect(client.auth.currentUser?.uid).toBe(who.uid);
    }
  });

  it.each([
    ['a passenger', { role: 'PASSENGER' }],
    ['a driver', { role: 'DRIVER' }],
    ['platform staff', { role: 'ADMIN' }],
    ['a half-set employee token', { role: 'EMPLOYEE' }],
  ])('turns away %s and signs them out', async (_who, claims) => {
    const other = await accountWith('emp-in-other', claims);
    const client = createClient();
    const error = await refusal(signInEmployee(client, { email: other.email, password: PASSWORD }));
    expect(error.message).toBe(EMPLOYEE_APP_REFUSAL);
    expect(error.kind).toBe('role-mismatch');
    expect(client.auth.currentUser).toBeNull();
  });

  it('refuses a wrong password in the usual way, and an empty form before asking', async () => {
    const roleless = await accountWith('emp-in-wrong', null);
    const wrong = await signInEmployee(createClient(), {
      email: roleless.email,
      password: 'not-the-password',
    }).then(
      () => null,
      (caught: unknown) => caught,
    );
    expect(describeAuthError(wrong).kind).toBe('invalid-credential');
    const error = await refusal(signInEmployee(createClient(), { email: '', password: '' }));
    expect(error.kind).toBe('validation');
  });
});

describe('joinCompany', () => {
  it('joins with the code, and the token carries the company afterwards', async () => {
    const boss = await founder('emp-join-boss', 'Join Ltd');
    const newcomer = await account('emp-join');
    const { code } = await invite(boss, newcomer.email);

    const result = await joinCompany(newcomer.client, { code, name: 'Nia Newcomer' });
    expect(result).toEqual({
      companyId: boss.companyId,
      companyRole: 'EMPLOYEE',
      status: 'accepted',
    });
    expect((await newcomer.user.getIdTokenResult()).claims).toMatchObject({
      role: 'EMPLOYEE',
      companyId: boss.companyId,
      companyRole: 'EMPLOYEE',
    });
    expect(await readMyCompanyName(newcomer.client)).toBe('Join Ltd');
  });

  it('keeps the server’s own words when the code is wrong, used or for someone else', async () => {
    const boss = await founder('emp-join-bad-boss');
    const first = await account('emp-join-first');
    const second = await account('emp-join-second');
    const { code } = await invite(boss, first.email);

    const wrong = await refusal(
      joinCompany(second.client, { code: 'not-a-real-code', name: 'Sam' }),
    );
    expect(wrong.message).toBe(INVALID);
    expect(wrong.kind).toBe('validation');
    // A live code used with someone else's email address says so.
    const elsewhere = await refusal(joinCompany(second.client, { code, name: 'Sam' }));
    expect(elsewhere.message).toBe('This invitation was sent to a different email address.');
    // The right person can still use it afterwards.
    await expect(joinCompany(first.client, { code, name: 'Fay' })).resolves.toMatchObject({
      status: 'accepted',
    });
    // And it works once.
    const reused = await refusal(joinCompany(second.client, { code, name: 'Sam' }));
    expect(reused.message).toBe(INVALID);
  });

  it('refuses an account that already has a role', async () => {
    const boss = await founder('emp-join-role-boss');
    const passenger = await accountWith('emp-join-passenger', { role: 'PASSENGER' });
    const { code } = await invite(boss, passenger.email);
    const error = await refusal(joinCompany(passenger.client, { code, name: 'Pat' }));
    expect(error.message).toContain('already has a role');
    expect((await admin().auth.getUser(passenger.uid)).customClaims).toEqual({ role: 'PASSENGER' });
  });

  it('refuses an account whose email is not verified', async () => {
    const boss = await founder('emp-join-unverified-boss');
    const unverified = await account('emp-join-unverified', false);
    const { code } = await invite(boss, unverified.email);
    const error = await refusal(joinCompany(unverified.client, { code, name: 'Una' }));
    expect(error.kind).toBe('permission');
    expect(error.message).toBe('Verify your email address first.');
    expect((await admin().auth.getUser(unverified.uid)).customClaims?.role).toBeUndefined();
  });
});

describe('readMyCompanyName', () => {
  it('is null for someone who has not joined a company', async () => {
    const roleless = await account('emp-name-none');
    expect(await readMyCompanyName(roleless.client)).toBeNull();
  });

  it('is null when nobody is signed in', async () => {
    expect(await readMyCompanyName(createClient())).toBeNull();
  });
});

describe('subscribeToNotices', () => {
  async function seed(recipientId: string, type: string, message: string, millis: number) {
    const ref = firestore().collection('notifications').doc();
    await ref.set({
      recipientId,
      type,
      message,
      relatedEntity: 'tripRequests/t',
      read: false,
      createdAt: Timestamp.fromMillis(millis),
    });
    return ref.id;
  }

  function firstResult(client: ReturnType<typeof createClient>, uid: string) {
    return new Promise<NoticeRow[]>((resolve, reject) => {
      const stop = subscribeToNotices(
        client,
        uid,
        (rows) => {
          stop();
          resolve(rows);
        },
        reject,
      );
    });
  }

  it('returns only the person’s own notices, newest first', async () => {
    const mine = await account('emp-notices-mine');
    const other = await account('emp-notices-other');
    const now = Date.now();
    await seed(mine.uid, 'MATCHED_INTO_SHARED_RIDE', 'Older.', now - 60_000);
    await seed(mine.uid, 'RELEASED_TO_SEARCHING', 'Newest.', now);
    await seed(mine.uid, 'DRIVER_DELAYED', 'Middle.', now - 30_000);
    await seed(other.uid, 'DRIVER_DELAYED', 'Not yours.', now);

    const rows = await firstResult(mine.client, mine.uid);
    expect(rows.map((row) => row.message)).toEqual(['Newest.', 'Middle.', 'Older.']);
    expect(rows[0]).toMatchObject({ type: 'RELEASED_TO_SEARCHING' });
    expect(rows[0]!.createdAt).toBe(now);
    expect(JSON.stringify(rows)).not.toContain('Not yours.');
  });

  it('is empty for someone with no notices', async () => {
    const quiet = await account('emp-notices-quiet');
    expect(await firstResult(quiet.client, quiet.uid)).toEqual([]);
  });

  it('is refused when asked for someone else’s notices, and for all of them', async () => {
    const mine = await account('emp-notices-nosy');
    const other = await account('emp-notices-victim');
    await seed(other.uid, 'DRIVER_DELAYED', 'Private.', Date.now());

    await expect(firstResult(mine.client, other.uid)).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(getDocs(collection(mine.client.firestore, 'notifications'))).rejects.toMatchObject(
      {
        code: 'permission-denied',
      },
    );
  });

  it('shows a company member the notices the server writes for them', async () => {
    const boss = await founder('emp-notices-boss');
    await seed(boss.uid, 'ROUTE_UPDATED_AFTER_DELAY', 'Your route changed.', Date.now());
    const rows = await firstResult(boss.client, boss.uid);
    expect(rows.map((row) => row.message)).toEqual(['Your route changed.']);
  });
});
