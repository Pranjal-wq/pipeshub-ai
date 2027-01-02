'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchLibraryPage } from './api';
import type { LibraryFilters, LibraryItem, LibraryKind, LibraryTab } from './types';

interface SourceState {
  page: number;
  hasMore: boolean;
  failed: boolean;
}

export function sourcesFor(tab: LibraryTab, projectsEnabled: boolean, f: LibraryFilters): LibraryKind[] {
  if (tab === 'chats') return ['chat'];
  if (tab === 'artifacts') return ['artifact'];
  if (tab === 'projects') return projectsEnabled ? ['project'] : [];
  if (tab === 'attachments') return ['attachment'];
  if (tab === 'schedules') return ['schedule'];
  if (tab === 'jobs') return ['job'];
  // Archived chats are a Chats-tab view only; All never shows them.
  return f.archived ? [] : ['chat', 'artifact', ...(projectsEnabled ? (['project'] as const) : [])];
}

const byRecent = (a: LibraryItem, b: LibraryItem) => b.when - a.when;

function merge(prev: LibraryItem[], next: LibraryItem[]): LibraryItem[] {
  const seen = new Map(prev.map((i) => [i.key, i]));
  next.forEach((i) => seen.set(i.key, i));
  return [...seen.values()].sort(byRecent);
}

/** Loads the chosen tab; one failing source leaves the others showing. */
export function useLibrary(tab: LibraryTab, filters: LibraryFilters, projectsEnabled: boolean) {
  const [items, setItems] = useState<LibraryItem[]>([]);
  const [sources, setSources] = useState<Partial<Record<LibraryKind, SourceState>>>({});
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const run = useRef(0);
  const { search, owner, archived } = filters;

  const load = useCallback(
    async (kinds: LibraryKind[], pages: Partial<Record<LibraryKind, number>>, reset: boolean) => {
      const id = ++run.current;
      const f = { search, owner, archived };
      const results = await Promise.allSettled(kinds.map((k) => fetchLibraryPage(k, pages[k] ?? 1, f)));
      if (id !== run.current) return;
      setItems((prev) => merge(reset ? [] : prev, results.flatMap((r) => (r.status === 'fulfilled' ? r.value.items : []))));
      setSources((prev) => {
        const next = reset ? {} : { ...prev };
        kinds.forEach((k, i) => {
          const r = results[i];
          next[k] =
            r.status === 'fulfilled'
              ? { page: pages[k] ?? 1, hasMore: r.value.hasMore, failed: false }
              : { page: prev[k]?.page ?? 0, hasMore: prev[k]?.hasMore ?? false, failed: true };
        });
        return next;
      });
    },
    [search, owner, archived],
  );

  useEffect(() => {
    const kinds = sourcesFor(tab, projectsEnabled, { search, owner, archived });
    setLoading(true);
    setItems([]);
    const timer = setTimeout(() => {
      void load(kinds, {}, true).finally(() => setLoading(false));
    }, search ? 250 : 0);
    return () => {
      clearTimeout(timer);
      run.current++;
    };
  }, [tab, projectsEnabled, search, owner, archived, load]);

  const kinds = sourcesFor(tab, projectsEnabled, { search, owner, archived });
  const pending = kinds.filter((k) => sources[k]?.hasMore || sources[k]?.failed);
  const failed = kinds.filter((k) => sources[k]?.failed);

  const loadMore = useCallback(async () => {
    setLoadingMore(true);
    const pages: Partial<Record<LibraryKind, number>> = {};
    pending.forEach((k) => {
      const s = sources[k]!;
      pages[k] = s.page + 1;
    });
    try {
      await load(pending, pages, false);
    } finally {
      setLoadingMore(false);
    }
  }, [pending, sources, load]);

  const retry = useCallback(() => {
    void load(failed, Object.fromEntries(failed.map((k) => [k, (sources[k]?.page ?? 0) + 1])), false);
  }, [failed, sources, load]);

  return {
    items,
    loading,
    loadingMore,
    failed,
    hasMore: kinds.some((k) => sources[k]?.hasMore),
    loadMore,
    retry,
  };
}
