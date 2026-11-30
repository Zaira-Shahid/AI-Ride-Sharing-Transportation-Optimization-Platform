'use client';

import { describeAuthError } from '@ridemesh/firebase';
import { useCallback, useEffect, useState } from 'react';

/** One page as the list functions in @ridemesh/firebase/company return it. */
interface PageResult<Row, Cursor> {
  rows: Row[];
  nextCursor: Cursor | null;
}

/**
 * The paging the console's lists share (copied and adapted from the admin console). It loads the
 * first page when the screen opens, appends the next on `loadMore`, and starts again from the first
 * page on `reload` (after a change, since rows move). `loadPage` must keep the same identity between
 * renders (wrap it in useCallback), or the list reloads on every render.
 */
export function usePagedList<Row, Cursor>(
  loadPage: (cursor: Cursor | null) => Promise<PageResult<Row, Cursor>>,
) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [cursor, setCursor] = useState<Cursor | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const page = await loadPage(null);
      setRows(page.rows);
      setCursor(page.nextCursor);
      setHasMore(page.nextCursor !== null);
      setError(null);
    } catch (caught) {
      setError(describeAuthError(caught).message);
    }
  }, [loadPage]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const loadMore = useCallback(async () => {
    if (cursor === null) return;
    setLoadingMore(true);
    try {
      const page = await loadPage(cursor);
      setRows((current) => [...(current ?? []), ...page.rows]);
      setCursor(page.nextCursor);
      setHasMore(page.nextCursor !== null);
    } catch (caught) {
      setError(describeAuthError(caught).message);
    } finally {
      setLoadingMore(false);
    }
  }, [cursor, loadPage]);

  return { rows, error, hasMore, loadingMore, loadMore, reload };
}
