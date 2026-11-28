'use client';

import { describeAuthError, type AuthFailure } from '@ridemesh/firebase';
import { getCompanyOverview } from '@ridemesh/firebase/company';
import { useAuth } from '@ridemesh/firebase/react';
import type { CompanyOverview } from '@ridemesh/tenancy';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { checklistFor } from '../lib/management';
import { overviewTiles } from '../lib/overview';
import { linkClass, secondaryButtonClass } from '../lib/ui';
import { PageShell } from './PageShell';

type State =
  | { status: 'loading' }
  | { status: 'ready'; overview: CompanyOverview }
  | { status: 'error'; failure: AuthFailure };

/** The overview: the company's name and four counts. Nothing about trips or places. */
export function OverviewView() {
  const { client } = useAuth();
  const [state, setState] = useState<State>({ status: 'loading' });

  const load = useCallback(async () => {
    setState({ status: 'loading' });
    try {
      setState({ status: 'ready', overview: await getCompanyOverview(client) });
    } catch (error) {
      setState({ status: 'error', failure: describeAuthError(error) });
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <PageShell title="Overview">
      {state.status === 'loading' ? (
        <p role="status" className="text-clean-white/70">
          Loading…
        </p>
      ) : null}

      {state.status === 'error' ? (
        <div role="alert" className="max-w-md space-y-3">
          <p className="rounded-md bg-danger-red/10 px-3 py-2 text-sm text-danger-text">
            {state.failure.message}
          </p>
          {state.failure.retryable ? (
            <button type="button" onClick={() => void load()} className={secondaryButtonClass}>
              Try again
            </button>
          ) : null}
        </div>
      ) : null}

      {state.status === 'ready' ? (
        <section aria-label="Company overview" className="space-y-6">
          <p data-testid="company-name" className="text-lg text-clean-white/80">
            {state.overview.companyName}
          </p>
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {overviewTiles(state.overview).map((tile) => (
              <li
                key={tile.key}
                data-testid={`tile-${tile.key}`}
                className="rounded-xl border border-white/10 bg-deep-slate p-5"
              >
                <h2 className="text-sm text-clean-white/70">
                  <Link href={tile.href} className={linkClass}>
                    {tile.label}
                  </Link>
                </h2>
                <p className="mt-2 text-3xl font-semibold tracking-tight">{tile.value}</p>
                <p className="mt-2 text-xs text-clean-white/60">{tile.hint}</p>
              </li>
            ))}
          </ul>
          <Checklist overview={state.overview} />
        </section>
      ) : null}
    </PageShell>
  );
}

/** The first steps for a new company. It disappears once every step is done. */
function Checklist({ overview }: { overview: CompanyOverview }) {
  const items = checklistFor(overview);
  if (items.length === 0) return null;
  return (
    <section
      aria-labelledby="get-started"
      className="max-w-md rounded-xl border border-white/10 bg-deep-slate p-5"
    >
      <h2 id="get-started" className="text-base font-medium">
        Get started
      </h2>
      <ol className="mt-3 space-y-2 text-sm">
        {items.map((item) => (
          <li key={item.key} data-testid={`step-${item.key}`} className="flex items-center gap-2">
            <span aria-hidden="true">{item.done ? '✓' : '○'}</span>
            {item.href && !item.done ? (
              <Link href={item.href} className={linkClass}>
                {item.label}
              </Link>
            ) : (
              <span className={item.done ? 'text-clean-white/70 line-through' : ''}>
                {item.label}
              </span>
            )}
            {item.done ? <span className="sr-only">(done)</span> : null}
          </li>
        ))}
      </ol>
    </section>
  );
}
