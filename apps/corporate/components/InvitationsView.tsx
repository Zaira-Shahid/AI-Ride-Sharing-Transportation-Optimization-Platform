'use client';

import { describeAuthError } from '@ridemesh/firebase';
import {
  inviteEmployee,
  listInvitations,
  readCompanySettings,
  revokeInvitation,
} from '@ridemesh/firebase/company';
import { useAuth } from '@ridemesh/firebase/react';
import type { InvitationRow, InviteEmployeeResult } from '@ridemesh/tenancy';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  formatDate,
  invitationMessage,
  invitationStatusLabel,
  validateInviteEmail,
} from '../lib/management';
import { inputClass, primaryButtonClass, secondaryButtonClass } from '../lib/ui';
import { ErrorNotice, InfoNotice } from './AuthCard';
import { ConfirmDialog } from './ConfirmDialog';
import { EmptyState } from './EmptyState';
import { PageShell } from './PageShell';
import { StatusBadge } from './StatusBadge';
import { TextField } from './TextField';

type Role = 'EMPLOYEE' | 'COMPANY_ADMIN';

interface Created {
  email: string;
  companyRole: Role;
  result: InviteEmployeeResult;
}

const TONES = {
  PENDING: 'waiting',
  ACCEPTED: 'good',
  REVOKED: 'neutral',
  EXPIRED: 'neutral',
} as const;

/**
 * Invitations. Creating one shows its code once, with a message ready to send: nothing is emailed
 * from here, the administrator shares the code themselves. The server keeps only a hash of the code,
 * so after this panel is closed (or the page reloaded) the code cannot be shown again.
 */
export function InvitationsView() {
  const { client } = useAuth();
  const [rows, setRows] = useState<InvitationRow[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [companyName, setCompanyName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('EMPLOYEE');
  const [emailError, setEmailError] = useState<string | undefined>();
  const [failure, setFailure] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [created, setCreated] = useState<Created | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<InvitationRow | null>(null);

  const load = useCallback(async () => {
    try {
      setRows((await listInvitations(client)).rows);
      setLoadError(null);
    } catch (error) {
      setLoadError(describeAuthError(error).message);
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    readCompanySettings(client)
      .then((settings) => setCompanyName(settings.name))
      .catch(() => undefined);
  }, [client]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFailure(null);
    setCopied(null);
    const checked = validateInviteEmail(email);
    if (!checked.ok) {
      setEmailError(checked.error);
      return;
    }
    setEmailError(undefined);
    setSubmitting(true);
    try {
      const result = await inviteEmployee(client, { email: checked.email, companyRole: role });
      setCreated({ email: checked.email, companyRole: role, result });
      setEmail('');
      await load();
    } catch (error) {
      setFailure(describeAuthError(error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const message = created
    ? invitationMessage({
        companyName,
        code: created.result.code,
        expiresAt: created.result.expiresAt,
        companyRole: created.companyRole,
      })
    : '';

  const copy = async (what: 'code' | 'message') => {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(what === 'code' ? created.result.code : message);
      setCopied(what === 'code' ? 'The code is copied.' : 'The message is copied.');
    } catch {
      setCopied('Copying is not available here. Select the text and copy it yourself.');
    }
  };

  return (
    <PageShell title="Invitations">
      <div className="max-w-3xl space-y-8">
        <form onSubmit={(event) => void submit(event)} className="space-y-4" noValidate>
          <h2 className="text-base font-medium">Invite someone</h2>
          {failure ? <ErrorNotice message={failure} /> : null}
          <TextField
            label="Email address"
            type="email"
            autoComplete="off"
            value={email}
            onChange={(value) => {
              setEmail(value);
              setEmailError(undefined);
            }}
            error={emailError}
            hint="They must use this same email address when they join."
            disabled={submitting}
          />
          <div className="text-sm text-clean-white/80">
            <label htmlFor="invite-role">Role</label>
            <select
              id="invite-role"
              value={role}
              onChange={(event) => setRole(event.target.value as Role)}
              disabled={submitting}
              className={inputClass}
            >
              <option value="EMPLOYEE">Employee</option>
              <option value="COMPANY_ADMIN">Administrator</option>
            </select>
          </div>
          <button type="submit" disabled={submitting} className={`${primaryButtonClass} sm:w-auto`}>
            {submitting ? 'Creating…' : 'Create invitation'}
          </button>
        </form>

        {created ? (
          <section
            aria-labelledby="created-title"
            className="space-y-3 rounded-xl border border-electric-cyan/40 bg-deep-slate p-5"
          >
            <h2 id="created-title" className="text-base font-medium">
              Invitation for {created.email}
            </h2>
            <p className="text-sm text-amber">
              This code is shown once. It cannot be shown again, so copy it now. If it is lost,
              revoke the invitation and make a new one.
            </p>
            <p>
              <span className="text-sm text-clean-white/70">Invitation code</span>
              <code
                data-testid="invitation-code"
                className="mt-1 block break-all rounded-md bg-white/5 px-3 py-2 font-mono text-sm"
              >
                {created.result.code}
              </code>
            </p>
            <div>
              <span className="text-sm text-clean-white/70">Message to send</span>
              <pre
                data-testid="invitation-message"
                className="mt-1 whitespace-pre-wrap rounded-md bg-white/5 px-3 py-2 text-sm"
              >
                {message}
              </pre>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void copy('code')}
                className={secondaryButtonClass}
              >
                Copy code
              </button>
              <button
                type="button"
                onClick={() => void copy('message')}
                className={secondaryButtonClass}
              >
                Copy message
              </button>
              <button
                type="button"
                onClick={() => {
                  setCreated(null);
                  setCopied(null);
                }}
                className={secondaryButtonClass}
              >
                I have shared it
              </button>
            </div>
            {copied ? <InfoNotice message={copied} /> : null}
          </section>
        ) : null}

        <section aria-labelledby="list-title" className="space-y-3">
          <h2 id="list-title" className="text-base font-medium">
            All invitations
          </h2>
          {loadError ? <ErrorNotice message={loadError} /> : null}
          {rows === null && !loadError ? (
            <p role="status" className="text-clean-white/70">
              Loading…
            </p>
          ) : null}
          {rows !== null && rows.length === 0 ? (
            <EmptyState
              title="No invitations yet"
              description="Invite a colleague above. Their invitation will be listed here."
            />
          ) : null}
          {rows !== null && rows.length > 0 ? (
            <div className="overflow-x-auto rounded-lg border border-white/10">
              <table className="w-full min-w-[36rem] text-left text-sm">
                <caption className="sr-only">Invitations to your company</caption>
                <thead className="border-b border-white/10 text-clean-white/70">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-medium">
                      Email
                    </th>
                    <th scope="col" className="px-4 py-3 font-medium">
                      Role
                    </th>
                    <th scope="col" className="px-4 py-3 font-medium">
                      Status
                    </th>
                    <th scope="col" className="px-4 py-3 font-medium">
                      Sent
                    </th>
                    <th scope="col" className="px-4 py-3 font-medium">
                      Expires
                    </th>
                    <th scope="col" className="px-4 py-3 font-medium">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.invitationId} className="border-b border-white/5 last:border-0">
                      <th scope="row" className="px-4 py-3 font-normal">
                        {row.email}
                      </th>
                      <td className="px-4 py-3">
                        {row.companyRole === 'COMPANY_ADMIN' ? 'Administrator' : 'Employee'}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge tone={TONES[row.status]}>
                          {invitationStatusLabel(row.status)}
                        </StatusBadge>
                      </td>
                      <td className="px-4 py-3">{formatDate(row.createdAt)}</td>
                      <td className="px-4 py-3">{formatDate(row.expiresAt)}</td>
                      <td className="px-4 py-3">
                        {row.status === 'PENDING' ? (
                          <button
                            type="button"
                            aria-label={`Revoke the invitation for ${row.email}`}
                            onClick={() => setRevoking(row)}
                            className={secondaryButtonClass}
                          >
                            Revoke
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>
      </div>

      {revoking ? (
        <ConfirmDialog
          title="Revoke invitation"
          confirmLabel="Revoke"
          destructive
          onConfirm={async () => {
            await revokeInvitation(client, revoking.invitationId);
            setRevoking(null);
            await load();
          }}
          onCancel={() => setRevoking(null)}
        >
          <p>
            Revoke the invitation for <strong>{revoking.email}</strong>? Their code stops working.
            You can invite them again afterwards.
          </p>
        </ConfirmDialog>
      ) : null}
    </PageShell>
  );
}
