// Which step of becoming a driver an employee is on (module A5b, docs/a5-employee-app-design.md). A plain
// function of what is stored, so every combination can be unit tested. The screens only draw what it says.

export type Verification = 'PENDING' | 'VERIFIED' | 'REJECTED';

export interface DriveInput {
  /** The employee's own membership, or null when it could not be found. */
  member: { canDrive: boolean; driverRequested: boolean } | null;
  /** The driver profile, or null when there is none yet. */
  driver: { verificationStatus: Verification; verificationReason: string | null } | null;
  /** The vehicle, or null when there is none yet. */
  vehicle: {
    verificationStatus: Verification;
    verificationReason: string | null;
    seatCapacity: number | null;
  } | null;
}

export interface Rejection {
  target: 'DRIVER' | 'VEHICLE';
  reason: string | null;
}

/**
 * - not-applied: has not asked to drive yet.
 * - needs-vehicle: applied, but the vehicle (or its seats) is not in yet.
 * - waiting: everything is in and the administrator has not decided.
 * - rejected: the administrator (or platform staff) rejected the driver profile or the vehicle.
 * - approved: allowed to drive and both are verified: the driver Home applies.
 */
export type DriveState =
  | { kind: 'not-applied' }
  | { kind: 'needs-vehicle' }
  | { kind: 'waiting'; pending: ('DRIVER' | 'VEHICLE')[] }
  | { kind: 'rejected'; rejections: Rejection[] }
  | { kind: 'approved' };

export function driveState({ member, driver, vehicle }: DriveInput): DriveState {
  if (
    member?.canDrive === true &&
    driver?.verificationStatus === 'VERIFIED' &&
    vehicle?.verificationStatus === 'VERIFIED'
  ) {
    return { kind: 'approved' };
  }

  const rejections: Rejection[] = [];
  if (driver?.verificationStatus === 'REJECTED') {
    rejections.push({ target: 'DRIVER', reason: driver.verificationReason });
  }
  if (vehicle?.verificationStatus === 'REJECTED') {
    rejections.push({ target: 'VEHICLE', reason: vehicle.verificationReason });
  }
  if (rejections.length > 0) return { kind: 'rejected', rejections };

  if (driver === null && member?.driverRequested !== true) return { kind: 'not-applied' };
  // Applied. Without a vehicle, or with one that has no seats yet, there is nothing to review.
  if (vehicle === null || vehicle.seatCapacity === null) return { kind: 'needs-vehicle' };

  const pending: ('DRIVER' | 'VEHICLE')[] = [];
  if (driver?.verificationStatus !== 'VERIFIED') pending.push('DRIVER');
  if (vehicle.verificationStatus !== 'VERIFIED') pending.push('VEHICLE');
  return { kind: 'waiting', pending };
}

/** What the "waiting" step says is being looked at, in words. */
export function pendingSummary(pending: readonly ('DRIVER' | 'VEHICLE')[]): string {
  const both = pending.includes('DRIVER') && pending.includes('VEHICLE');
  if (both) return 'Your driver details and your vehicle';
  if (pending.includes('VEHICLE')) return 'Your vehicle';
  if (pending.includes('DRIVER')) return 'Your driver details';
  return 'Your application';
}

export function rejectionLabel(target: Rejection['target']): string {
  return target === 'DRIVER' ? 'Driver details' : 'Vehicle';
}
