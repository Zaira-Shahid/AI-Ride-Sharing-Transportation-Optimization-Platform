'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { primaryButtonClass, secondaryButtonClass } from '../lib/ui';
import { ErrorNotice } from './AuthCard';

interface ConfirmDialogProps {
  title: string;
  /** What will happen, naming the person it happens to. */
  children: ReactNode;
  confirmLabel: string;
  /** Makes the confirm button red, for what cannot easily be undone. */
  destructive?: boolean;
  /** Runs when confirmed. A thrown message is shown in the dialog, which stays open. */
  onConfirm: () => Promise<void>;
  onCancel: () => void;
  /** Disables confirm until true (for a required reason). */
  canConfirm?: boolean;
}

/**
 * A confirmation, as the browser's own modal dialog: focus moves into it, Tab stays inside it, and
 * Escape closes it. A refusal from the server is shown inside the dialog so it is never missed.
 */
export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  destructive = false,
  onConfirm,
  onCancel,
  canConfirm = true,
}: ConfirmDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'Something went wrong. Please try again.',
      );
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby="confirm-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onCancel();
      }}
      className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-xl border border-white/10 bg-deep-slate p-6 text-clean-white backdrop:bg-midnight-navy/70"
    >
      <h2 id="confirm-title" className="text-lg font-semibold tracking-tight">
        {title}
      </h2>
      <div className="mt-3 space-y-3 text-sm text-clean-white/80">{children}</div>
      {error ? (
        <div className="mt-3">
          <ErrorNotice message={error} />
        </div>
      ) : null}
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onCancel} disabled={busy} className={secondaryButtonClass}>
          Cancel
        </button>
        <button
          type="button"
          onClick={() => void confirm()}
          disabled={busy || !canConfirm}
          className={`${primaryButtonClass} w-auto! ${destructive ? 'bg-danger-text!' : ''}`}
        >
          {busy ? 'Working…' : confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
