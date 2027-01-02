export const LIBRARY_TABS = ['all', 'chats', 'artifacts', 'projects', 'attachments', 'schedules', 'jobs'] as const;
export type LibraryTab = (typeof LIBRARY_TABS)[number];
export type LibraryKind = 'chat' | 'artifact' | 'project' | 'attachment' | 'schedule' | 'job';

export interface LibraryItem {
  key: string;
  kind: LibraryKind;
  id: string;
  title: string;
  href: string;
  /** Last activity, ms since epoch; 0 when unknown. */
  when: number;
  shared: boolean;
  pinned: boolean;
  archived: boolean;
  artifactType?: string;
  /** Title of the chat an artifact came from. */
  sourceTitle?: string;
  /** A schedule's or job's state word, a `library.state.*` key. */
  state?: string;
}

export const OWNERS = ['anyone', 'mine', 'shared'] as const;
export type LibraryOwner = (typeof OWNERS)[number];

export interface LibraryFilters {
  search: string;
  owner: LibraryOwner;
  archived: boolean;
}

export const parseOwner = (value: string | null): LibraryOwner =>
  (OWNERS as readonly string[]).includes(value ?? '') ? (value as LibraryOwner) : 'anyone';

export const parseTab = (value: string | null): LibraryTab =>
  (LIBRARY_TABS as readonly string[]).includes(value ?? '') ? (value as LibraryTab) : 'all';

/** Tabs that read the harness, so they exist only while it is on. */
export const HARNESS_TABS: readonly LibraryTab[] = ['schedules', 'jobs'];

export const QUICK_FILTERS = ['pinned', 'shared', 'week'] as const;
export type QuickFilter = (typeof QUICK_FILTERS)[number];

export const parseQuick = (value: string | null): QuickFilter | null =>
  (QUICK_FILTERS as readonly string[]).includes(value ?? '') ? (value as QuickFilter) : null;

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export function applyQuick(items: LibraryItem[], quick: QuickFilter | null, now = Date.now()): LibraryItem[] {
  if (quick === 'pinned') return items.filter((i) => i.pinned);
  if (quick === 'shared') return items.filter((i) => i.shared);
  if (quick === 'week') return items.filter((i) => i.when >= now - WEEK_MS);
  return items;
}

/** Which quick filters mean something on a tab: only chats and projects pin; schedules and jobs are never shared. */
export function quickFiltersFor(tab: LibraryTab): readonly QuickFilter[] {
  if (tab === 'schedules' || tab === 'jobs') return ['week'];
  if (tab === 'artifacts' || tab === 'attachments') return ['shared', 'week'];
  return QUICK_FILTERS;
}
