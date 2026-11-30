import {
  COMPANY_NAME_MAX,
  DECLINE_WINDOW_MAX_MINUTES,
  DECLINE_WINDOW_MIN_MINUTES,
  EMAIL_MAX,
  type CompanyOverview,
  type DriverApplicationRow,
  type EmployeeRow,
  type UpdateCompanySettingsInput,
  type VerificationStatus,
} from '@ridemesh/tenancy';
import { REVIEW_REASON_MAX_LENGTH } from '@ridemesh/types';

// The logic behind the management screens (module A4b, docs/a4-company-dashboard-design.md), as plain
// functions so every rule can be tested without a browser: what each row may do, what a form accepts,
// what the invitation message says.

export function formatDate(millis: number | null): string {
  if (millis === null || millis <= 0) return '—';
  return new Date(millis).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** How a person is named on screen: their name, else their email, else a plain fallback. */
export function whoIs(person: { name: string | null; email: string | null }): string {
  return person.name ?? person.email ?? 'Unnamed employee';
}

// ---------------------------------------------------------------------------------------------
// Employees

export interface EmployeeActions {
  makeAdministrator: boolean;
  makeEmployee: boolean;
  remove: boolean;
  revokeDriving: boolean;
}

/** What an administrator can do to one row. Someone already removed has nothing left to change. */
export function employeeActions(row: EmployeeRow): EmployeeActions {
  const active = row.status === 'ACTIVE';
  return {
    makeAdministrator: active && row.companyRole === 'EMPLOYEE',
    makeEmployee: active && row.companyRole === 'COMPANY_ADMIN',
    remove: active,
    revokeDriving: active && row.canDrive,
  };
}

export function roleLabel(role: EmployeeRow['companyRole']): string {
  return role === 'COMPANY_ADMIN' ? 'Administrator' : 'Employee';
}

export function driverLabel(row: EmployeeRow): string {
  if (row.status === 'REMOVED') return '—';
  return row.canDrive ? 'Approved driver' : 'Not a driver';
}

// ---------------------------------------------------------------------------------------------
// Reasons (rejecting and revoking)

export type ReasonValidation = { ok: true; reason: string } | { ok: false; error: string };

export function validateReason(raw: string): ReasonValidation {
  const reason = raw.trim();
  if (reason.length === 0)
    return { ok: false, error: 'Give a reason, so the employee can see it.' };
  if (reason.length > REVIEW_REASON_MAX_LENGTH) {
    return {
      ok: false,
      error: `The reason must be ${REVIEW_REASON_MAX_LENGTH} characters or fewer.`,
    };
  }
  return { ok: true, reason };
}

// ---------------------------------------------------------------------------------------------
// Invitations

export type InviteValidation = { ok: true; email: string } | { ok: false; error: string };

/** Light check before sending; the server validates properly and has the final word. */
export function validateInviteEmail(raw: string): InviteValidation {
  const email = raw.trim().toLowerCase();
  if (email.length === 0 || email.length > EMAIL_MAX || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: 'Enter a valid email address.' };
  }
  return { ok: true, email };
}

/**
 * The message an administrator copies and sends themselves (nothing is emailed from here). It names
 * the company, gives the code and says when it stops working.
 */
export function invitationMessage(input: {
  companyName: string;
  code: string;
  expiresAt: number;
  companyRole: 'COMPANY_ADMIN' | 'EMPLOYEE';
}): string {
  const as = input.companyRole === 'COMPANY_ADMIN' ? ' as an administrator' : '';
  return [
    `You have been invited to join ${input.companyName || 'our company'}${as} on RideMesh.`,
    `Your invitation code: ${input.code}`,
    `Enter it in the RideMesh employee app with the email address this was sent to. It works until ${formatDate(input.expiresAt)}.`,
  ].join('\n');
}

export function invitationStatusLabel(status: 'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED') {
  return { PENDING: 'Pending', ACCEPTED: 'Accepted', REVOKED: 'Revoked', EXPIRED: 'Expired' }[
    status
  ];
}

// ---------------------------------------------------------------------------------------------
// Driver applications

export interface ApplicationActions {
  approve: boolean;
  /** Why approving is not offered, in words for the administrator. */
  approveBlocked: string | null;
  rejectDriver: boolean;
  rejectVehicle: boolean;
}

/**
 * What an administrator can do with one application. Approving needs a vehicle to look at, and an
 * administrator cannot approve themselves (the server refuses too).
 */
export function applicationActions(
  row: DriverApplicationRow,
  selfUid: string | null,
): ApplicationActions {
  let approveBlocked: string | null = null;
  if (row.uid === selfUid) {
    approveBlocked = 'You cannot approve your own application. Ask another administrator.';
  } else if (row.vehicle === null) {
    approveBlocked = 'The employee has not added a vehicle yet.';
  }
  return {
    approve: approveBlocked === null,
    approveBlocked,
    rejectDriver:
      row.uid !== selfUid && row.driverStatus !== null && row.driverStatus !== 'REJECTED',
    rejectVehicle: row.uid !== selfUid && row.vehicle !== null && row.vehicle.status !== 'REJECTED',
  };
}

export function verificationLabel(status: VerificationStatus | null): string {
  if (status === null) return 'Not started';
  return { PENDING: 'Waiting for review', VERIFIED: 'Approved', REJECTED: 'Rejected' }[status];
}

// ---------------------------------------------------------------------------------------------
// Settings

export interface SettingsValues {
  name: string;
  window: string;
}

export interface SettingsBaseline {
  name: string;
  driverDeclineWindowMinutes: number;
}

export type SettingsValidation =
  | { ok: true; changes: UpdateCompanySettingsInput | null }
  | { ok: false; errors: Partial<Record<keyof SettingsValues, string>> };

/**
 * Checks the settings form and works out what actually changed. `changes` is null when nothing
 * differs, so the Save button has nothing to send.
 */
export function validateSettings(
  baseline: SettingsBaseline,
  values: SettingsValues,
): SettingsValidation {
  const errors: Partial<Record<keyof SettingsValues, string>> = {};
  const name = values.name.trim();
  if (name.length < 2) errors.name = 'Enter your company name (at least 2 characters).';
  else if (name.length > COMPANY_NAME_MAX) {
    errors.name = `The company name must be ${COMPANY_NAME_MAX} characters or fewer.`;
  }

  const rawWindow = values.window.trim();
  const window = Number(rawWindow);
  // Plain digits only: Number() would also take '1e1', '0x10' and '+5'.
  if (
    !/^\d{1,2}$/.test(rawWindow) ||
    !Number.isInteger(window) ||
    window < DECLINE_WINDOW_MIN_MINUTES ||
    window > DECLINE_WINDOW_MAX_MINUTES
  ) {
    errors.window = `Enter a whole number of minutes from ${DECLINE_WINDOW_MIN_MINUTES} to ${DECLINE_WINDOW_MAX_MINUTES}.`;
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const changes: UpdateCompanySettingsInput = {
    ...(name !== baseline.name ? { name } : {}),
    ...(window !== baseline.driverDeclineWindowMinutes
      ? { driverDeclineWindowMinutes: window }
      : {}),
  };
  return { ok: true, changes: Object.keys(changes).length > 0 ? changes : null };
}

/** What the window setting means, in words. */
export function windowExplanation(minutes: number): string {
  if (minutes === 0) {
    return 'A match is final at once: the driver cannot decline it.';
  }
  return `A driver has ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} to decline a match. If they do nothing, the match stands.`;
}

// ---------------------------------------------------------------------------------------------
// Overview checklist

export interface ChecklistItem {
  key: 'company' | 'invite' | 'driver';
  label: string;
  done: boolean;
  href: string | null;
}

/** The "get started" steps. Empty once all are done, so the checklist disappears. */
export function checklistFor(overview: CompanyOverview): ChecklistItem[] {
  const items: ChecklistItem[] = [
    { key: 'company', label: 'Create your company', done: true, href: null },
    {
      key: 'invite',
      label: 'Invite your first colleague',
      done: overview.employees > 1 || overview.pendingInvitations > 0,
      href: '/invitations',
    },
    {
      key: 'driver',
      label: 'Approve your first driver',
      done: overview.approvedDrivers > 0,
      href: '/driver-applications',
    },
  ];
  return items.every((item) => item.done) ? [] : items;
}
