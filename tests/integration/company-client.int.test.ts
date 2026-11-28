import { describe, expect, it } from 'vitest';
import { AuthFlowError } from '../../packages/firebase/src/auth-errors';
import {
  approveEmployeeDriver,
  createCompany,
  getCompanyOverview,
  inviteEmployee,
  listDriverApplications,
  listEmployees,
  listInvitations,
  readCompanySettings,
  rejectEmployeeDriver,
  removeEmployee,
  revokeEmployeeDriver,
  revokeInvitation,
  setEmployeeRole,
  updateCompanySettings,
} from '../../packages/firebase/src/company';
import { account, call, founder, joined } from './company-support';

// Module A4b: the company console's client wrappers (@ridemesh/firebase/company) against the real
// functions, rules and emulators. The screens call exactly these.

let plateCounter = 0;
const vehicle = () => ({
  type: 'CAR',
  make: 'Toyota',
  model: 'Corolla',
  plateNumber: `CLI-${Date.now() % 100000}-${plateCounter++}`,
});

/** The refusal a wrapper gives: a plain message from the server, not a generic one. */
async function refusal(work: Promise<unknown>) {
  const error = await work.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(AuthFlowError);
  return error as AuthFlowError;
}

describe('createCompany', () => {
  it('creates the company and leaves the token carrying the new claims', async () => {
    const acc = await account('client-create');
    const result = await createCompany(acc.client, { name: 'Client Ltd', ownerName: 'Cleo' });
    expect(result.status).toBe('created');

    const claims = (await acc.user.getIdTokenResult()).claims;
    expect(claims).toMatchObject({
      role: 'EMPLOYEE',
      companyId: result.companyId,
      companyRole: 'COMPANY_ADMIN',
    });
    expect(await readCompanySettings(acc.client)).toEqual({
      name: 'Client Ltd',
      driverDeclineWindowMinutes: 5,
    });
  });

  it("keeps the server's own words when it refuses", async () => {
    const boss = await founder('client-create-refused');
    const worker = await joined(boss, 'client-create-refused-worker');
    const error = await refusal(
      createCompany(worker.client, { name: 'Second Ltd', ownerName: 'W' }),
    );
    expect(error.message).toBe(
      'This account already has a role and cannot join or create a company.',
    );
    expect(error.kind).toBe('validation');
  });
});

describe('settings', () => {
  it('reads and changes the settings, and an ordinary employee cannot change them', async () => {
    const boss = await founder('client-settings', 'Before Ltd');
    expect(await readCompanySettings(boss.client)).toEqual({
      name: 'Before Ltd',
      driverDeclineWindowMinutes: 5,
    });

    expect(
      await updateCompanySettings(boss.client, {
        name: 'After Ltd',
        driverDeclineWindowMinutes: 9,
      }),
    ).toEqual({ status: 'updated', name: 'After Ltd', driverDeclineWindowMinutes: 9 });
    expect(await readCompanySettings(boss.client)).toEqual({
      name: 'After Ltd',
      driverDeclineWindowMinutes: 9,
    });

    const worker = await joined(boss, 'client-settings-worker');
    const error = await refusal(updateCompanySettings(worker.client, { name: 'Hijacked' }));
    expect(error.kind).toBe('permission');
    expect(error.message).toBe('Only a company administrator can do this.');
    expect((await readCompanySettings(boss.client)).name).toBe('After Ltd');
  });

  it("will not read a company's settings for an account that has no company", async () => {
    const outsider = await account('client-settings-outsider');
    const error = await refusal(readCompanySettings(outsider.client));
    expect(error.kind).toBe('permission');
  });
});

describe('the management screens, end to end through the wrappers', () => {
  it('invites, lists and revokes invitations without ever returning the code again', async () => {
    const boss = await founder('client-invite');
    const email = `client-invite-${Date.now()}@example.test`;
    const invited = await inviteEmployee(boss.client, { email, companyRole: 'EMPLOYEE' });
    expect(invited.code).toBeTruthy();

    const listed = await listInvitations(boss.client);
    const row = listed.rows.find((entry) => entry.invitationId === invited.invitationId);
    expect(row).toMatchObject({ email, companyRole: 'EMPLOYEE', status: 'PENDING' });
    expect(JSON.stringify(listed)).not.toContain(invited.code);

    const duplicate = await refusal(
      inviteEmployee(boss.client, { email, companyRole: 'EMPLOYEE' }),
    );
    expect(duplicate.message).toContain('already has a pending invitation');

    expect(await revokeInvitation(boss.client, invited.invitationId)).toEqual({
      status: 'revoked',
    });
    const after = await listInvitations(boss.client);
    expect(after.rows.find((entry) => entry.invitationId === invited.invitationId)?.status).toBe(
      'REVOKED',
    );
  });

  it('lists employees, changes a role, refuses to leave no administrator, and removes someone', async () => {
    const boss = await founder('client-employees');
    const worker = await joined(boss, 'client-employees-worker');

    const page = await listEmployees(boss.client, null);
    expect(page.nextCursor).toBeNull();
    expect(page.rows.map((row) => [row.uid, row.companyRole, row.status]).sort()).toEqual(
      [
        [boss.uid, 'COMPANY_ADMIN', 'ACTIVE'],
        [worker.uid, 'EMPLOYEE', 'ACTIVE'],
      ].sort(),
    );

    // The only administrator cannot step down.
    const last = await refusal(
      setEmployeeRole(boss.client, { uid: boss.uid, companyRole: 'EMPLOYEE' }),
    );
    expect(last.message).toContain('at least one administrator');

    expect(
      await setEmployeeRole(boss.client, { uid: worker.uid, companyRole: 'COMPANY_ADMIN' }),
    ).toEqual({
      status: 'changed',
    });
    expect(await removeEmployee(boss.client, worker.uid)).toEqual({ status: 'removed' });
    const removed = (await listEmployees(boss.client, null)).rows.find(
      (row) => row.uid === worker.uid,
    );
    expect(removed?.status).toBe('REMOVED');
  });

  it('reviews a driver application: reject with a reason, then approve, then revoke', async () => {
    const boss = await founder('client-drivers');
    const worker = await joined(boss, 'client-drivers-worker');
    await call(worker.client, 'applyToDrive');
    await call(worker.client, 'saveEmployeeVehicle', vehicle());

    const waiting = await listDriverApplications(boss.client);
    expect(waiting.rows).toHaveLength(1);
    expect(waiting.rows[0]).toMatchObject({ uid: worker.uid, needsReview: true });
    expect((await getCompanyOverview(boss.client)).driverApplications).toBe(1);

    expect(
      await rejectEmployeeDriver(boss.client, {
        uid: worker.uid,
        target: 'VEHICLE',
        reason: 'The plate is unreadable',
      }),
    ).toEqual({ status: 'rejected' });
    const rejected = (await listDriverApplications(boss.client)).rows[0];
    expect(rejected?.vehicle).toMatchObject({
      status: 'REJECTED',
      reason: 'The plate is unreadable',
    });

    await call(worker.client, 'requestEmployeeDriverReview', { target: 'VEHICLE' });
    expect(await approveEmployeeDriver(boss.client, worker.uid)).toEqual({ status: 'approved' });
    expect(await getCompanyOverview(boss.client)).toMatchObject({
      driverApplications: 0,
      approvedDrivers: 1,
    });

    expect(await revokeEmployeeDriver(boss.client, worker.uid, 'No longer needed')).toEqual({
      status: 'revoked',
    });
    expect((await getCompanyOverview(boss.client)).approvedDrivers).toBe(0);
  });

  it('refuses an administrator approving their own application, in words they can read', async () => {
    const boss = await founder('client-self-approve');
    await call(boss.client, 'applyToDrive');
    await call(boss.client, 'saveEmployeeVehicle', vehicle());
    const error = await refusal(approveEmployeeDriver(boss.client, boss.uid));
    expect(error.kind).toBe('permission');
    expect(error.message).toContain('your own');
  });
});
