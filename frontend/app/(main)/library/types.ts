export const LIBRARY_TABS = ['all', 'chats', 'artifacts', 'projects'] as const;
export type LibraryTab = (typeof LIBRARY_TABS)[number];
export type LibraryKind = 'chat' | 'artifact' | 'project';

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
