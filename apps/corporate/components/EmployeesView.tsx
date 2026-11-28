'use client';

import {
  listEmployees,
  removeEmployee,
  revokeEmployeeDriver,
  setEmployeeRole,
} from '@ridemesh/firebase/company';
import { useAuth } from '@ridemesh/firebase/react';
import type { EmployeeRow } from '@ridemesh/tenancy';
import { useCallback, useState } from 'react';
import {
  driverLabel,
  employeeActions,
  formatDate,
  roleLabel,
  validateReason,
  whoIs,
} from '../lib/management';
import { inputClass, secondaryButtonClass } from '../lib/ui';
import { ConfirmDialog } from './ConfirmDialog';
import { EmptyState } from './EmptyState';
import { LoadMoreButton } from './LoadMoreButton';
import { PageShell } from './PageShell';
import { StatusBadge } from './StatusBadge';
import { usePagedList } from './usePagedList';

type Pending =
  | { kind: 'promote' | 'demote' | 'remove'; row: EmployeeRow }
  | { kind: 'revoke'; row: EmployeeRow };

/** Everyone in the company, with what an administrator can do to each. Nothing about trips or places. */
export function EmployeesView() {
  const { client, user, refresh } = useAuth();
  const loadPage = useCallback((cursor: string | null) => listEmployees(client, cursor), [client]);
  const { rows, error, hasMore, loadingMore, loadMore, reload } = usePagedList(loadPage);
  const [pending, setPending] = useState<Pending | null>(null);
  const [reason, setReason] = useState('');

  const close = () => {
    setPending(null);
    setReason('');
  };

  const confirm = async () => {
    if (!pending) return;
    const { row } = pending;
    if (pending.kind === 'promote') {
      await setEmployeeRole(client, { uid: row.uid, companyRole: 'COMPANY_ADMIN' });
    } else if (pending.kind === 'demote') {
      await setEmployeeRole(client, { uid: row.uid, companyRole: 'EMPLOYEE' });
    } else if (pending.kind === 'remove') {
      await removeEmployee(client, row.uid);
    } else {
      const checked = validateReason(reason);
      if (!checked.ok) throw new Error(checked.error);
      await revokeEmployeeDriver(client, row.uid, checked.reason);
    }
    close();
    await reload();
    // Changing your own role or removing yourself changes what your token says.
    if (row.uid === user?.uid) await refresh().catch(() => undefined);
  };

  return (
    <PageShell title="Employees">
      {error ? (
        <p
          role="alert"
          className="max-w-md rounded-md bg-danger-red/10 px-3 py-2 text-sm text-danger-text"
        >
          {error}
        </p>
      ) : null}
      {rows === null && !error ? (
        <p role="status" className="text-clean-white/70">
          Loading…
        </p>
      ) : null}
      {rows !== null && rows.length === 0 ? (
        <EmptyState
          title="No employees yet"
          description="Invite your colleagues to get started."
          action={{ href: '/invitations', label: 'Invite someone' }}
        />
      ) : null}

      {rows !== null && rows.length > 0 ? (
        <div className="space-y-4">
          <div className="overflow-x-auto rounded-lg border border-white/10">
            <table className="w-full min-w-[40rem] text-left text-sm">
              <caption className="sr-only">Employees of your company</caption>
              <thead className="border-b border-white/10 text-clean-white/70">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Name
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Role
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Driver
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Joined
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const actions = employeeActions(row);
                  const who = whoIs(row);
                  const isYou = row.uid === user?.uid;
                  return (
                    <tr key={row.uid} className="border-b border-white/5 last:border-0">
                      <th scope="row" className="px-4 py-3 font-normal">
                        <span className="block">
                          {who}
                          {isYou ? <span className="text-clean-white/70"> (you)</span> : null}
                        </span>
                        {row.name && row.email ? (
                          <span className="block text-xs text-clean-white/60">{row.email}</span>
                        ) : null}
                      </th>
                      <td className="px-4 py-3">
                        {row.status === 'REMOVED' ? (
                          <StatusBadge tone="neutral">Removed</StatusBadge>
                        ) : (
                          roleLabel(row.companyRole)
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {row.canDrive && row.status === 'ACTIVE' ? (
                          <StatusBadge tone="good">{driverLabel(row)}</StatusBadge>
                        ) : (
                          <span className="text-clean-white/70">{driverLabel(row)}</span>
                        )}
                      </td>
                      <td className="px-4 py-3">{formatDate(row.joinedAt)}</td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-2">
                          {actions.makeAdministrator ? (
                            <button
                              type="button"
                              aria-label={`Make ${who} an administrator`}
                              onClick={() => setPending({ kind: 'promote', row })}
                              className={secondaryButtonClass}
                            >
                              Make administrator
                            </button>
                          ) : null}
                          {actions.makeEmployee ? (
                            <button
                              type="button"
                              aria-label={`Make ${who} an ordinary employee`}
                              onClick={() => setPending({ kind: 'demote', row })}
                              className={secondaryButtonClass}
                            >
                              Make employee
                            </button>
                          ) : null}
                          {actions.revokeDriving ? (
                            <button
                              type="button"
                              aria-label={`Revoke driving for ${who}`}
                              onClick={() => setPending({ kind: 'revoke', row })}
                              className={secondaryButtonClass}
                            >
                              Revoke driving
                            </button>
                          ) : null}
                          {actions.remove ? (
                            <button
                              type="button"
                              aria-label={`Remove ${who}`}
                              onClick={() => setPending({ kind: 'remove', row })}
                              className={secondaryButtonClass}
                            >
                              Remove
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <LoadMoreButton visible={hasMore} loading={loadingMore} onClick={() => void loadMore()} />
        </div>
      ) : null}

      {pending?.kind === 'promote' ? (
        <ConfirmDialog
          title="Make administrator"
          confirmLabel="Make administrator"
          onConfirm={confirm}
          onCancel={close}
        >
          <p>
            Make <strong>{whoIs(pending.row)}</strong> an administrator? They will be able to invite
            and remove people, approve drivers and change the company&apos;s settings.
          </p>
        </ConfirmDialog>
      ) : null}

      {pending?.kind === 'demote' ? (
        <ConfirmDialog
          title="Make ordinary employee"
          confirmLabel="Make employee"
          onConfirm={confirm}
          onCancel={close}
        >
          <p>
            {pending.row.uid === user?.uid ? (
              <>
                Make <strong>yourself</strong> an ordinary employee? You will lose access to this
                console.
              </>
            ) : (
              <>
                Make <strong>{whoIs(pending.row)}</strong> an ordinary employee? They will no longer
                be able to manage the company.
              </>
            )}
          </p>
        </ConfirmDialog>
      ) : null}

      {pending?.kind === 'remove' ? (
        <ConfirmDialog
          title="Remove from the company"
          confirmLabel="Remove"
          destructive
          onConfirm={confirm}
          onCancel={close}
        >
          <p>
            {pending.row.uid === user?.uid ? (
              <>
                Remove <strong>yourself</strong> from the company?
              </>
            ) : (
              <>
                Remove <strong>{whoIs(pending.row)}</strong> from the company?
              </>
            )}{' '}
            They lose access at once, can no longer ride or drive, and any open ride is released.
            Their past rides stay as counts only.
          </p>
        </ConfirmDialog>
      ) : null}

      {pending?.kind === 'revoke' ? (
        <ConfirmDialog
          title="Revoke driving"
          confirmLabel="Revoke driving"
          destructive
          canConfirm={validateReason(reason).ok}
          onConfirm={confirm}
          onCancel={close}
        >
          <p>
            <strong>{whoIs(pending.row)}</strong> will stop being a driver and be taken offline.
            They can still ride.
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
