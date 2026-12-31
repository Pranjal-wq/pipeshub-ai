import { ChatApi } from '../chat/api';
import { ProjectApi } from '../chat/project-api';
import { ArtifactsApi } from '../artifacts/api';
import { buildChatHref } from '../chat/build-chat-url';
import type { Conversation } from '../chat/types';
import type { ProjectSummary } from '../chat/project-types';
import type { ArtifactListItem } from '../artifacts/types';
import type { LibraryFilters, LibraryItem, LibraryKind } from './types';

export const PAGE_SIZE = 20;

export interface LibraryPage {
  items: LibraryItem[];
  hasMore: boolean;
}

const time = (value: number | string | null | undefined): number => {
  if (typeof value === 'number') return value;
  const ms = value ? Date.parse(value) : NaN;
  return Number.isNaN(ms) ? 0 : ms;
};

export function chatItem(c: Conversation, archived: boolean): LibraryItem {
  return {
    key: `chat:${c.id}`,
    kind: 'chat',
    id: c.id,
    title: c.title,
    href: archived
      ? `/workspace/archived-chats/?conversationId=${encodeURIComponent(c.id)}`
      : buildChatHref({ agentId: c.agentKey, projectId: c.projectId, conversationId: c.id }),
    when: c.lastActivityAt ?? time(c.updatedAt),
    shared: Boolean(c.isShared) || c.isOwner === false,
    pinned: Boolean(c.isPinned),
    archived,
  };
}

export function artifactItem(a: ArtifactListItem): LibraryItem {
  const archived = Boolean(a.conversationArchived);
  const href = a.conversationId
    ? archived
      ? `/workspace/archived-chats/?conversationId=${encodeURIComponent(a.conversationId)}`
      : buildChatHref({ agentId: a.agentKey, projectId: a.projectId, conversationId: a.conversationId })
    : '/artifacts/';
  return {
    key: `artifact:${a.artifactId}`,
    kind: 'artifact',
    id: a.artifactId,
    title: a.name,
    href,
    when: a.updatedAt ?? a.createdAt ?? 0,
    shared: a.role === 'READER',
    pinned: false,
    archived,
    artifactType: a.artifactType,
    sourceTitle: a.conversationTitle,
  };
}

export function projectItem(p: ProjectSummary): LibraryItem {
  return {
    key: `project:${p._id}`,
    kind: 'project',
    id: p._id,
    title: p.name,
    href: `/projects/?projectId=${encodeURIComponent(p._id)}`,
    when: p.lastActivityAt || time(p.updatedAt),
    shared: p.role !== 'owner',
    pinned: Boolean(p.isPinned),
    archived: Boolean(p.isArchived),
  };
}

/** One page of one source. Each source filters "shared" and "archived" its own way. */
export async function fetchLibraryPage(kind: LibraryKind, page: number, f: LibraryFilters): Promise<LibraryPage> {
  const search = f.search.trim() || undefined;
  if (kind === 'chat') {
    if (f.archived) {
      const r = search
        ? await ChatApi.searchArchivedConversations({ search, page, limit: PAGE_SIZE })
        : await ChatApi.fetchArchivedConversations({ page, limit: PAGE_SIZE });
      return { items: r.conversations.map((c) => chatItem(c, true)), hasMore: page < r.pagination.totalPages };
    }
    const sources = f.owner === 'anyone' ? (['owned', 'shared'] as const) : ([f.owner === 'mine' ? 'owned' : 'shared'] as const);
    const rs = await Promise.all(
      sources.map((source) => ChatApi.fetchConversations(page, PAGE_SIZE, { source, search, suppressErrorToast: true })),
    );
    return {
      items: rs.flatMap((r) => r.conversations.map((c) => chatItem(c, false))),
      hasMore: rs.some((r) => page < r.pagination.totalPages),
    };
  }
  if (kind === 'artifact') {
    const r = await ArtifactsApi.list({
      page,
      limit: PAGE_SIZE,
      search,
      sortBy: 'updatedAtTimestamp',
      sortOrder: 'desc',
      ownership: f.owner === 'anyone' ? 'all' : f.owner,
    });
    return { items: r.items.map(artifactItem), hasMore: page < r.pagination.totalPages };
  }
  const r = await ProjectApi.list(
    { page, limit: PAGE_SIZE, search, scope: f.owner === 'anyone' ? 'all' : f.owner, includeArchived: false },
    { suppressErrorToast: true },
  );
  return { items: r.projects.map(projectItem), hasMore: page < r.pagination.totalPages };
}
