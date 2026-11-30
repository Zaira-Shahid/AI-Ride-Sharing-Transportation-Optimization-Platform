'use client';

import { secondaryButtonClass } from '../lib/ui';

/** The "Load more" under a paged list; nothing when the list has no further page. */
export function LoadMoreButton({
  visible,
  loading,
  onClick,
}: {
  visible: boolean;
  loading: boolean;
  onClick: () => void;
}) {
  if (!visible) return null;
  return (
    <button type="button" disabled={loading} onClick={onClick} className={secondaryButtonClass}>
      {loading ? 'Loading…' : 'Load more'}
    </button>
  );
}
