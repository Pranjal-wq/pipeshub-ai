import { ChatApi } from '../chat/api';
import { ProjectApi } from '../chat/project-api';
import { ArtifactsApi } from '../artifacts/api';
import { SchedulesApi } from '../workspace/schedules/api';
import { isHarnessError } from '../workspace/harness-ui/refusal';
import { JobsApi } from '@/lib/harness-jobs/jobs-api';
import { statusOfPersonRun } from '@/lib/harness-jobs/jobs-list';
import { chatAtHref } from '../jobs/url-params';
import { buildChatHref } from '../chat/build-chat-url';
import type { Conversation } from '../chat/types';
import type { OwnChatAttachment } from '../chat/api';
import type { ProjectSummary } from '../chat/project-types';
import type { ArtifactListItem } from '../artifacts/types';
import type { Schedule } from '../workspace/schedules/types';
import type { PersonRuns } from '@/lib/contracts/harness/generated/ext/pipeshub/api/person-runs';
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

export function attachmentItem(a: OwnChatAttachment): LibraryItem {
  return {
    key: `attachment:${a.conversationId}:${a.recordId}`,
    kind: 'attachment',
    id: a.recordId,
    title: a.recordName,
    href: a.archived
      ? `/workspace/archived-chats/?conversationId=${encodeURIComponent(a.conversationId)}`
      : buildChatHref({ agentId: a.agentKey, projectId: a.projectId, conversationId: a.conversationId }),
    when: a.createdAt,
    shared: a.shared === true,
    pinned: false,
    archived: a.archived,
    artifactType: (a.extension || '').toUpperCase() || undefined,
    sourceTitle: a.conversationTitle,
  };
}

export function scheduleItem(s: Schedule): LibraryItem {
  return {
    key: `schedule:${s.id}`,
    kind: 'schedule',
    id: s.id,
    title: s.name,
    href: '/workspace/schedules/',
    when: time(s.createdAt),
    shared: false,
    pinned: false,
    archived: false,
    sourceTitle: s.agentName ?? undefined,
    state: s.status,
  };
}

export function jobItem(r: PersonRuns['runs'][number]): LibraryItem {
  return {
    key: `job:${r.runId}`,
    kind: 'job',
    id: r.runId,
    title: r.title || r.agentName || r.conversationTitle || r.runId,
    href: chatAtHref({ conversationId: r.sessionId, agentKey: r.agentKey, jobRunId: r.runId }),
    when: r.updatedAt,
    shared: false,
    pinned: false,
    archived: false,
    sourceTitle: r.conversationTitle ?? undefined,
    state: statusOfPersonRun(r),
  };
}

const matches = (item: LibraryItem, search?: string) =>
  !search || `${item.title} ${item.sourceTitle ?? ''}`.toLowerCase().includes(search.toLowerCase());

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
  if (kind === 'attachment') {
    // Like chats: "anyone" is the caller's own and the shared ones, read side by side.
    const owners = f.owner === 'anyone' ? (['mine', 'shared'] as const) : ([f.owner] as const);
    const rs = await Promise.all(
      owners.map((owner) =>
        ChatApi.fetchOwnAttachments({ page, limit: PAGE_SIZE, search, archived: f.archived, owner }),
      ),
    );
    return {
      items: rs.flatMap((r) => r.items.map(attachmentItem)),
      hasMore: rs.some((r) => page < r.pagination.totalPages),
    };
  }
  // shortcut: schedules and jobs are the caller's own, read whole (the newest 100 jobs) and searched here, not paged; add a cursor when someone has more.
  if (kind === 'schedule') {
    // An org with scheduled runs off has no schedules to list; that is not a failed read.
    const mine = await SchedulesApi.list('mine').catch((e: unknown) => {
      if (isHarnessError(e) && e.code === 'SCHEDULED_RUNS_DISABLED') return [];
      throw e;
    });
    return { items: mine.map(scheduleItem).filter((i) => matches(i, search)), hasMore: false };
  }
  if (kind === 'job') {
    const r = await JobsApi.personJobs({ limit: 100 });
    return { items: r.runs.map(jobItem).filter((i) => matches(i, search)), hasMore: false };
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
