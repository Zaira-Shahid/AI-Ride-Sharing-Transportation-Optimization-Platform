'use client';

import { describeAuthError } from '@ridemesh/firebase';
import {
  approveEmployeeDriver,
  listDriverApplications,
  rejectEmployeeDriver,
} from '@ridemesh/firebase/company';
import { useAuth } from '@ridemesh/firebase/react';
import type { DriverApplicationRow, VerificationStatus } from '@ridemesh/tenancy';
import { useCallback, useEffect, useState } from 'react';
import {
  applicationActions,
  formatDate,
  validateReason,
  verificationLabel,
  whoIs,
} from '../lib/management';
import { inputClass, primaryButtonClass, secondaryButtonClass } from '../lib/ui';
import { ErrorNotice } from './AuthCard';
import { ConfirmDialog } from './ConfirmDialog';
import { EmptyState } from './EmptyState';
import { PageShell } from './PageShell';
import { StatusBadge } from './StatusBadge';

const TONES: Record<VerificationStatus, 'good' | 'waiting' | 'bad'> = {
  VERIFIED: 'good',
  PENDING: 'waiting',
  REJECTED: 'bad',
};

type Rejecting = { row: DriverApplicationRow; target: 'DRIVER' | 'VEHICLE' };

/**
 * Employees who asked to drive. The administrator looks at the person and their vehicle (type, make,
 * model, plate, seats) and approves or rejects with a reason. Nothing about trips or places.
 */
export function ApplicationsView() {
  const { client, user } = useAuth();
  const [rows, setRows] = useState<DriverApplicationRow[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [approving, setApproving] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<Rejecting | null>(null);
  const [reason, setReason] = useState('');

  const load = useCallback(async () => {
    try {
      setRows((await listDriverApplications(client)).rows);
      setLoadError(null);
    } catch (error) {
      setLoadError(describeAuthError(error).message);
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const approve = async (row: DriverApplicationRow) => {
    setApproving(row.uid);
    setActionError(null);
    try {
      await approveEmployeeDriver(client, row.uid);
      await load();
    } catch (error) {
      setActionError(describeAuthError(error).message);
    } finally {
      setApproving(null);
    }
  };

  const closeReject = () => {
    setRejecting(null);
    setReason('');
  };

  return (
    <PageShell title="Driver applications">
      <div className="max-w-4xl space-y-4">
        {loadError ? <ErrorNotice message={loadError} /> : null}
        {actionError ? <ErrorNotice message={actionError} /> : null}
        {rows === null && !loadError ? (
          <p role="status" className="text-clean-white/70">
            Loading…
          </p>
        ) : null}
        {rows !== null && rows.length === 0 ? (
          <EmptyState
            title="Nobody is waiting"
            description="When an employee applies to drive, their application will appear here for you to review."
          />
        ) : null}

        {rows !== null && rows.length > 0 ? (
          <ul className="space-y-4">
            {rows.map((row) => {
              const actions = applicationActions(row, user?.uid ?? null);
              const who = whoIs(row);
              const blockedId = `blocked-${row.uid}`;
              return (
                <li
                  key={row.uid}
                  aria-label={`Application from ${who}`}
                  className="space-y-3 rounded-xl border border-white/10 bg-deep-slate p-5"
                >
                  <div>
                    <h2 className="text-base font-medium">
                      {who}
                      {row.uid === user?.uid ? (
                        <span className="text-clean-white/70"> (you)</span>
                      ) : null}
                    </h2>
                    {row.name && row.email ? (
                      <p className="text-xs text-clean-white/60">{row.email}</p>
                    ) : null}
                    <p className="text-xs text-clean-white/60">
                      Applied {formatDate(row.requestedAt)}
                    </p>
                  </div>

                  <dl className="grid gap-3 text-sm sm:grid-cols-2">
                    <div>
                      <dt className="text-clean-white/70">Driver profile</dt>
                      <dd className="mt-1 space-y-1">
                        {row.driverStatus ? (
                          <StatusBadge tone={TONES[row.driverStatus]}>
                            {verificationLabel(row.driverStatus)}
                          </StatusBadge>
                        ) : (
                          <span>{verificationLabel(null)}</span>
                        )}
                        {row.driverStatus === 'REJECTED' && row.driverReason ? (
                          <span className="block text-xs text-clean-white/70">
                            Reason: {row.driverReason}
                          </span>
                        ) : null}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-clean-white/70">Vehicle</dt>
                      <dd className="mt-1 space-y-1">
                        {row.vehicle ? (
                          <>
                            <span className="block">
                              {row.vehicle.make} {row.vehicle.model} (
                              {row.vehicle.type.toLowerCase()}
                              ), plate {row.vehicle.plateNumber}
                              {row.vehicle.seatCapacity !== null
                                ? `, ${row.vehicle.seatCapacity} seats`
                                : ''}
                            </span>
                            <StatusBadge tone={TONES[row.vehicle.status]}>
                              {verificationLabel(row.vehicle.status)}
                            </StatusBadge>
                            {row.vehicle.status === 'REJECTED' && row.vehicle.reason ? (
                              <span className="block text-xs text-clean-white/70">
                                Reason: {row.vehicle.reason}
                              </span>
                            ) : null}
                          </>
                        ) : (
                          <span>No vehicle added yet</span>
                        )}
                      </dd>
                    </div>
                  </dl>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      aria-label={`Approve ${who} as a driver`}
                      aria-describedby={actions.approveBlocked ? blockedId : undefined}
                      disabled={!actions.approve || approving === row.uid}
                      onClick={() => void approve(row)}
                      className={`${primaryButtonClass} w-auto!`}
                    >
                      {approving === row.uid ? 'Approving…' : 'Approve'}
                    </button>
                    {actions.rejectDriver ? (
                      <button
                        type="button"
                        aria-label={`Reject the driver profile of ${who}`}
                        onClick={() => setRejecting({ row, target: 'DRIVER' })}
                        className={secondaryButtonClass}
                      >
                        Reject driver
                      </button>
                    ) : null}
                    {actions.rejectVehicle ? (
                      <button
                        type="button"
                        aria-label={`Reject the vehicle of ${who}`}
                        onClick={() => setRejecting({ row, target: 'VEHICLE' })}
                        className={secondaryButtonClass}
                      >
                        Reject vehicle
                      </button>
                    ) : null}
                  </div>
                  {actions.approveBlocked ? (
                    <p id={blockedId} className="text-xs text-clean-white/70">
                      {actions.approveBlocked}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>

      {rejecting ? (
        <ConfirmDialog
          title={rejecting.target === 'DRIVER' ? 'Reject driver profile' : 'Reject vehicle'}
          confirmLabel="Reject"
          destructive
          canConfirm={validateReason(reason).ok}
          onConfirm={async () => {
            const checked = validateReason(reason);
            if (!checked.ok) throw new Error(checked.error);
            await rejectEmployeeDriver(client, {
              uid: rejecting.row.uid,
              target: rejecting.target,
              reason: checked.reason,
            });
            closeReject();
            await load();
          }}
          onCancel={closeReject}
        >
          <p>
            Reject the {rejecting.target === 'DRIVER' ? 'driver profile' : 'vehicle'} of{' '}
            <strong>{whoIs(rejecting.row)}</strong>? They will see your reason and can fix it and
            ask for another review.
          </p>
          <label className="block">
            Reason (the employee can see it)
            <input
              type="text"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              className={inputClass}
            />
          </label>
        </ConfirmDialog>
      ) : null}
    </PageShell>
  );
}
