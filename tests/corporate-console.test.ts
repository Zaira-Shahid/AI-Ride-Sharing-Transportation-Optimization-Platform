import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateCreateCompany } from '../apps/corporate/lib/forms';
import { NAV_ITEMS } from '../apps/corporate/lib/navigation';
import { overviewTiles } from '../apps/corporate/lib/overview';
import {
  applicationActions,
  checklistFor,
  employeeActions,
  formatDate,
  invitationMessage,
  validateInviteEmail,
  validateReason,
  validateSettings,
  whoIs,
  windowExplanation,
} from '../apps/corporate/lib/management';
import { redirectFor, type ConsoleStatus } from '../apps/corporate/lib/routing';
import type { DriverApplicationRow, EmployeeRow } from '../packages/tenancy/src';

// The company console's own logic (module A4a, docs/a4-company-dashboard-design.md), as plain
// functions: who may be on which page, what the forms accept, what the overview says.

const ENTRY_PAGES = ['/sign-in', '/sign-up', '/reset-password', '/verify-email', '/create-company'];
const DASHBOARD_PAGES = ['/', '/employees', '/settings', '/anything-else'];

describe('redirectFor', () => {
  it('sends a signed-out visitor to sign in from every page except the three open ones', () => {
    for (const page of ['/sign-in', '/sign-up', '/reset-password']) {
      expect(redirectFor('signedOut', page), page).toBeNull();
    }
    for (const page of ['/', '/verify-email', '/create-company', '/employees']) {
      expect(redirectFor('signedOut', page), page).toBe('/sign-in');
    }
  });

  it('keeps an unverified account on the verification page', () => {
    expect(redirectFor('unverified', '/verify-email')).toBeNull();
    for (const page of ['/', '/sign-in', '/create-company', '/employees']) {
      expect(redirectFor('unverified', page), page).toBe('/verify-email');
    }
  });

  it('keeps an account with no company on the create-company page', () => {
    expect(redirectFor('needsCompany', '/create-company')).toBeNull();
    for (const page of ['/', '/sign-in', '/verify-email', '/employees']) {
      expect(redirectFor('needsCompany', page), page).toBe('/create-company');
    }
  });

  it('lets an administrator into the dashboard and out of the entry pages', () => {
    for (const page of DASHBOARD_PAGES) expect(redirectFor('admin', page), page).toBeNull();
    for (const page of ENTRY_PAGES) expect(redirectFor('admin', page), page).toBe('/');
  });

  it('never moves a visitor who is still loading or who was refused', () => {
    for (const status of ['loading', 'refused'] as ConsoleStatus[]) {
      for (const page of [...ENTRY_PAGES, ...DASHBOARD_PAGES]) {
        expect(redirectFor(status, page), `${status} ${page}`).toBeNull();
      }
    }
  });

  it('never lets anyone but an administrator reach a dashboard page', () => {
    const dashboardOnly = [...DASHBOARD_PAGES].filter((page) => !ENTRY_PAGES.includes(page));
    for (const status of ['signedOut', 'unverified', 'needsCompany'] as ConsoleStatus[]) {
      for (const page of dashboardOnly) {
        expect(redirectFor(status, page), `${status} ${page}`).not.toBeNull();
      }
    }
  });
});

describe('navigation', () => {
  it('offers only screens that exist, each once', () => {
    const hrefs = NAV_ITEMS.map((item) => item.href);
    expect(hrefs).toEqual(['/', '/employees', '/invitations', '/driver-applications', '/settings']);
    expect(new Set(hrefs).size).toBe(hrefs.length);
    for (const href of hrefs) {
      const page = join(__dirname, '..', 'apps', 'corporate', 'app', href, 'page.tsx');
      expect(existsSync(page), href).toBe(true);
    }
  });

  it('links every overview tile to a screen in the menu', () => {
    const hrefs = NAV_ITEMS.map((item) => item.href);
    const tiles = overviewTiles({
      companyName: 'Acme',
      employees: 2,
      pendingInvitations: 1,
      driverApplications: 1,
      approvedDrivers: 1,
    });
    for (const tile of tiles) expect(hrefs, tile.key).toContain(tile.href);
  });
});

describe('validateCreateCompany', () => {
  const good = { companyName: 'Acme Ltd', ownerName: 'Ada Lovelace', phone: '' };

  it('accepts good details, trims them, and leaves out an empty phone', () => {
    expect(validateCreateCompany(good)).toEqual({
      ok: true,
      data: { name: 'Acme Ltd', ownerName: 'Ada Lovelace' },
    });
    expect(
      validateCreateCompany({
        companyName: '  Acme  ',
        ownerName: ' Ada ',
        phone: ' +44 20 7946 0958 ',
      }),
    ).toEqual({
      ok: true,
      data: { name: 'Acme', ownerName: 'Ada', phone: '+44 20 7946 0958' },
    });
  });

  it('explains each problem next to its field', () => {
    const result = validateCreateCompany({ companyName: 'A', ownerName: '   ', phone: 'abc' });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(Object.keys(result.errors).sort()).toEqual(['companyName', 'ownerName', 'phone']);
      expect(result.errors.companyName).toMatch(/at least 2/);
      expect(result.errors.ownerName).toMatch(/full name/);
      expect(result.errors.phone).toMatch(/valid phone/);
    }
  });

  it.each([
    ['a name of 100 characters', { ...good, companyName: 'x'.repeat(100) }, true],
    ['a name of 101 characters', { ...good, companyName: 'x'.repeat(101) }, false],
    ['an owner name of 100 characters', { ...good, ownerName: 'x'.repeat(100) }, true],
    ['an owner name of 101 characters', { ...good, ownerName: 'x'.repeat(101) }, false],
    ['a phone with too few digits', { ...good, phone: '123456' }, false],
    ['a phone with 7 digits', { ...good, phone: '1234567' }, true],
    ['a phone with 15 digits', { ...good, phone: '123456789012345' }, true],
    ['a phone with 16 digits', { ...good, phone: '1234567890123456' }, false],
    ['a phone of 32 characters', { ...good, phone: `+1${' '.repeat(23)}2345678` }, true],
    ['a phone of 33 characters', { ...good, phone: `+1${' '.repeat(24)}2345678` }, false],
  ])('treats %s correctly', (_label, values, ok) => {
    expect(validateCreateCompany(values).ok).toBe(ok);
  });
});

describe('overviewTiles', () => {
  const overview = {
    companyName: 'Acme',
    employees: 1,
    pendingInvitations: 0,
    driverApplications: 0,
    approvedDrivers: 0,
  };

  it('has the four counts in order, and nothing else', () => {
    expect(overviewTiles(overview).map((tile) => [tile.key, tile.value])).toEqual([
      ['employees', 1],
      ['pendingInvitations', 0],
      ['driverApplications', 0],
      ['approvedDrivers', 0],
    ]);
  });

  it('says what to do when the company has just started', () => {
    const tiles = overviewTiles(overview);
    expect(tiles[0]!.hint).toMatch(/Just you/);
    expect(tiles[1]!.hint).toMatch(/No invitations/);
    expect(tiles[2]!.hint).toMatch(/Nobody is waiting/);
    expect(tiles[3]!.hint).toMatch(/No employee is approved/);
  });

  it('uses the singular and the plural correctly', () => {
    const one = overviewTiles({
      ...overview,
      pendingInvitations: 1,
      driverApplications: 1,
      approvedDrivers: 1,
    });
    expect(one[1]!.hint).toBe('1 invitation is waiting to be accepted.');
    expect(one[2]!.hint).toBe('1 employee is waiting for a decision.');
    expect(one[3]!.hint).toBe('1 employee is approved to offer rides.');

    const many = overviewTiles({
      ...overview,
      employees: 5,
      pendingInvitations: 3,
      driverApplications: 2,
      approvedDrivers: 4,
    });
    expect(many[0]!.hint).toMatch(/Active members/);
    expect(many[1]!.hint).toBe('3 invitations are waiting to be accepted.');
    expect(many[2]!.hint).toBe('2 employees are waiting for a decision.');
    expect(many[3]!.hint).toBe('4 employees are approved to offer rides.');
  });
});

const employee = (over: Partial<EmployeeRow> = {}): EmployeeRow => ({
  uid: 'u1',
  name: 'Ada Lovelace',
  email: 'ada@example.test',
  companyRole: 'EMPLOYEE',
  status: 'ACTIVE',
  canDrive: false,
  joinedAt: Date.UTC(2026, 10, 3),
  ...over,
});

describe('employeeActions', () => {
  it('offers promotion to an employee and demotion to an administrator, never both', () => {
    expect(employeeActions(employee())).toEqual({
      makeAdministrator: true,
      makeEmployee: false,
      remove: true,
      revokeDriving: false,
    });
    expect(employeeActions(employee({ companyRole: 'COMPANY_ADMIN' }))).toMatchObject({
      makeAdministrator: false,
      makeEmployee: true,
    });
  });

  it('offers revoking only to an approved driver', () => {
    expect(employeeActions(employee({ canDrive: true })).revokeDriving).toBe(true);
    expect(employeeActions(employee({ canDrive: false })).revokeDriving).toBe(false);
  });

  it('offers nothing for someone who was removed', () => {
    expect(employeeActions(employee({ status: 'REMOVED', canDrive: true }))).toEqual({
      makeAdministrator: false,
      makeEmployee: false,
      remove: false,
      revokeDriving: false,
    });
  });
});

describe('whoIs and formatDate', () => {
  it('names a person by name, else email, else a plain fallback', () => {
    expect(whoIs({ name: 'Ada', email: 'a@x.test' })).toBe('Ada');
    expect(whoIs({ name: null, email: 'a@x.test' })).toBe('a@x.test');
    expect(whoIs({ name: null, email: null })).toBe('Unnamed employee');
  });

  it('formats dates the same everywhere, and shows a dash for none', () => {
    expect(formatDate(Date.UTC(2026, 10, 3, 23, 30))).toBe('3 Nov 2026');
    expect(formatDate(null)).toBe('—');
    expect(formatDate(0)).toBe('—');
  });
});

describe('validateReason', () => {
  it('needs a reason, trims it, and keeps it to 500 characters', () => {
    expect(validateReason('  Plate does not match  ')).toEqual({
      ok: true,
      reason: 'Plate does not match',
    });
    expect(validateReason('   ').ok).toBe(false);
    expect(validateReason('x'.repeat(500)).ok).toBe(true);
    expect(validateReason('x'.repeat(501)).ok).toBe(false);
  });
});

describe('validateInviteEmail', () => {
  it('accepts and lower-cases a plausible address', () => {
    expect(validateInviteEmail('  Ada@Example.TEST ')).toEqual({
      ok: true,
      email: 'ada@example.test',
    });
  });

  it.each([
    '',
    'ada',
    'ada@',
    '@example.test',
    'ada@example',
    'a b@example.test',
    `${'x'.repeat(250)}@e.co`,
  ])('refuses %j', (value) => {
    expect(validateInviteEmail(value).ok).toBe(false);
  });
});

describe('invitationMessage', () => {
  const expiresAt = Date.UTC(2026, 11, 5);

  it('names the company, gives the code once, and says when it stops working', () => {
    const text = invitationMessage({
      companyName: 'Acme Ltd',
      code: 'CODE-123',
      expiresAt,
      companyRole: 'EMPLOYEE',
    });
    expect(text).toContain('join Acme Ltd on RideMesh');
    expect(text.match(/CODE-123/g)).toHaveLength(1);
    expect(text).toContain('until 5 Dec 2026');
    expect(text).not.toContain('administrator');
  });

  it('says so when the invitation is for an administrator, and copes with no company name', () => {
    const text = invitationMessage({
      companyName: '',
      code: 'C',
      expiresAt,
      companyRole: 'COMPANY_ADMIN',
    });
    expect(text).toContain('join our company as an administrator');
  });
});

const application = (over: Partial<DriverApplicationRow> = {}): DriverApplicationRow => ({
  uid: 'u1',
  name: 'Ada',
  email: 'ada@example.test',
  requestedAt: 1,
  driverStatus: 'PENDING',
  driverReason: null,
  vehicle: {
    type: 'CAR',
    make: 'Toyota',
    model: 'Corolla',
    plateNumber: 'AB12',
    seatCapacity: 4,
    status: 'PENDING',
    reason: null,
  },
  needsReview: true,
  ...over,
});

describe('applicationActions', () => {
  it('lets an administrator approve and reject someone else with a vehicle', () => {
    expect(applicationActions(application(), 'boss')).toEqual({
      approve: true,
      approveBlocked: null,
      rejectDriver: true,
      rejectVehicle: true,
    });
  });

  it('never lets an administrator approve or reject their own application, and says why', () => {
    const own = applicationActions(application({ uid: 'boss' }), 'boss');
    expect(own.approve).toBe(false);
    expect(own.approveBlocked).toMatch(/own application/);
    expect(own.rejectDriver).toBe(false);
    expect(own.rejectVehicle).toBe(false);
  });

  it('cannot approve without a vehicle, and says why', () => {
    const none = applicationActions(application({ vehicle: null }), 'boss');
    expect(none.approve).toBe(false);
    expect(none.approveBlocked).toMatch(/vehicle/);
    expect(none.rejectVehicle).toBe(false);
  });

  it('does not offer to reject what is already rejected', () => {
    const done = applicationActions(
      application({
        driverStatus: 'REJECTED',
        vehicle: { ...application().vehicle!, status: 'REJECTED' },
      }),
      'boss',
    );
    expect(done.rejectDriver).toBe(false);
    expect(done.rejectVehicle).toBe(false);
  });
});

describe('validateSettings', () => {
  const baseline = { name: 'Acme Ltd', driverDeclineWindowMinutes: 5 };
  const same = { name: 'Acme Ltd', window: '5' };

  it('finds nothing to save when nothing differs', () => {
    expect(validateSettings(baseline, same)).toEqual({ ok: true, changes: null });
    expect(validateSettings(baseline, { name: '  Acme Ltd  ', window: ' 5 ' })).toEqual({
      ok: true,
      changes: null,
    });
  });

  it('sends only what changed', () => {
    expect(validateSettings(baseline, { ...same, name: 'Renamed' })).toEqual({
      ok: true,
      changes: { name: 'Renamed' },
    });
    expect(validateSettings(baseline, { ...same, window: '0' })).toEqual({
      ok: true,
      changes: { driverDeclineWindowMinutes: 0 },
    });
    expect(validateSettings(baseline, { name: 'Renamed', window: '30' })).toEqual({
      ok: true,
      changes: { name: 'Renamed', driverDeclineWindowMinutes: 30 },
    });
  });

  it.each(['', ' ', '31', '-1', '2.5', 'abc', '1e1', '0x10', '+5', '5 minutes'])(
    'refuses a window of %j',
    (window) => {
      const result = validateSettings(baseline, { ...same, window });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.errors.window).toMatch(/from 0 to 30/);
    },
  );

  it('refuses a name that is too short or too long', () => {
    expect(validateSettings(baseline, { ...same, name: 'A' }).ok).toBe(false);
    expect(validateSettings(baseline, { ...same, name: '   ' }).ok).toBe(false);
    expect(validateSettings(baseline, { ...same, name: 'x'.repeat(100) }).ok).toBe(true);
    expect(validateSettings(baseline, { ...same, name: 'x'.repeat(101) }).ok).toBe(false);
  });
});

describe('windowExplanation', () => {
  it('says what each setting means', () => {
    expect(windowExplanation(0)).toMatch(/final at once/);
    expect(windowExplanation(1)).toBe(
      'A driver has 1 minute to decline a match. If they do nothing, the match stands.',
    );
    expect(windowExplanation(5)).toMatch(/5 minutes/);
  });
});

describe('checklistFor', () => {
  const overview = {
    companyName: 'Acme',
    employees: 1,
    pendingInvitations: 0,
    driverApplications: 0,
    approvedDrivers: 0,
  };

  it('starts with the company created and two steps to do, each linking to its screen', () => {
    const items = checklistFor(overview);
    expect(items.map((item) => [item.key, item.done])).toEqual([
      ['company', true],
      ['invite', false],
      ['driver', false],
    ]);
    expect(items.find((item) => item.key === 'invite')?.href).toBe('/invitations');
    expect(items.find((item) => item.key === 'driver')?.href).toBe('/driver-applications');
  });

  it('counts a waiting invitation or a joined colleague as the first step done', () => {
    expect(checklistFor({ ...overview, pendingInvitations: 1 })[1]!.done).toBe(true);
    expect(checklistFor({ ...overview, employees: 2 })[1]!.done).toBe(true);
  });

  it('disappears once every step is done', () => {
    expect(checklistFor({ ...overview, employees: 3, approvedDrivers: 1 })).toEqual([]);
  });
});
