import Link from 'next/link';
import { linkClass } from '../lib/ui';

interface EmptyStateProps {
  title: string;
  description: string;
  /** Where to go to put something in the list. */
  action?: { href: string; label: string };
}

export function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <div className="flex min-h-48 flex-col items-center justify-center rounded-lg border border-dashed border-white/15 px-6 py-12 text-center">
      <h2 className="text-base font-medium">{title}</h2>
      <p className="mt-2 max-w-md text-sm text-clean-white/70">{description}</p>
      {action ? (
        <Link href={action.href} className={`${linkClass} mt-3 text-sm`}>
          {action.label}
        </Link>
      ) : null}
    </div>
  );
}
