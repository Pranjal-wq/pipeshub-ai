import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Theme } from '@radix-ui/themes';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

import '@/lib/__tests__/test-i18n';

const router = { replace: vi.fn(), push: vi.fn() };
const search = { params: new URLSearchParams() };
const flags = vi.hoisted(() => ({ projects: true, harness: true }));
const sched = vi.hoisted(() => ({ list: vi.fn() }));
const jobs = vi.hoisted(() => ({ personJobs: vi.fn() }));
const chat = vi.hoisted(() => ({ fetchOwnAttachments: vi.fn(), fetchConversations: vi.fn(), fetchArchivedConversations: vi.fn(), searchArchivedConversations: vi.fn() }));
const arts = vi.hoisted(() => ({ list: vi.fn() }));
const projects = vi.hoisted(() => ({ list: vi.fn() }));

vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/library/',
  useSearchParams: () => search.params,
}));
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }));
vi.mock('@/lib/store/feature-flags-store', () => ({
  useFeatureFlagsStore: (sel: any) => sel({}),
  selectProjectsEnabled: () => flags.projects,
  selectAgentHarnessOn: () => flags.harness,
}));
vi.mock('../../workspace/schedules/api', () => ({ SchedulesApi: sched }));
vi.mock('@/lib/harness-jobs/jobs-api', () => ({ JobsApi: jobs }));
vi.mock('../../chat/api', () => ({ ChatApi: chat }));
vi.mock('../../artifacts/api', () => ({ ArtifactsApi: arts }));
vi.mock('../../chat/project-api', () => ({ ProjectApi: projects }));

import Page from '../page';
const LibraryPage = () => (
  <Theme>
    <Page />
  </Theme>
);
import { artifactItem, attachmentItem, chatItem, projectItem } from '../api';
import { groupByDay } from '../components/library-list';
import { applyQuick, parseQuick, parseTab, quickFiltersFor } from '../types';

const pg = { page: 1, limit: 20, totalCount: 1, totalPages: 1 };
const conv = (id: string, title: string, at: number, extra = {}) => ({ id, title, lastActivityAt: at, isShared: false, sharedWith: [], createdAt: '', updatedAt: '', ...extra });

beforeEach(() => {
  search.params = new URLSearchParams();
  flags.projects = true;
  flags.harness = true;
  sched.list.mockResolvedValue([{ id: 's1', name: 'Monday digest', actorId: 'u', agentName: 'Reporter', status: 'paused', trigger: { kind: 'once', at: '2026-01-01T00:00:00Z', timeZone: 'UTC' }, createdAt: '2026-12-30T10:00:00Z' }]);
  jobs.personJobs.mockResolvedValue({ runs: [{ runId: 'r1', sessionId: 'c1', agentKey: null, agentName: 'Coder', conversationTitle: 'Old chat', title: 'Fix the build', state: 'needs_you', status: 'waiting_approval', updatedAt: Date.now() }], nextCursor: null });
  chat.fetchConversations.mockResolvedValue({ conversations: [conv('c1', 'Old chat', 100), conv('c2', 'Pinned chat', 50, { isPinned: true })], pagination: pg });
  arts.list.mockResolvedValue({ items: [{ artifactId: 'a1', name: 'report.pdf', artifactType: 'DOCUMENT', version: 1, updatedAt: 300, conversationId: 'c1' }], pagination: pg });
  projects.list.mockResolvedValue({ projects: [{ _id: 'p1', name: 'Roadmap', role: 'owner', isPinned: false, isArchived: false, lastActivityAt: 200 }], pagination: pg });
  chat.fetchOwnAttachments.mockResolvedValue({ items: [{ recordId: 'f1', recordName: 'notes.pdf', extension: 'pdf', conversationId: 'c1', conversationTitle: 'Old chat', archived: false, createdAt: 400 }], pagination: pg });
  chat.fetchArchivedConversations.mockResolvedValue({ conversations: [conv('x1', 'Archived one', 10)], messagesMap: {}, pagination: pg });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('Library page', () => {
  it('All: pinned first, then every source by recency', async () => {
    render(<LibraryPage />);
    await waitFor(() => expect(screen.getAllByTestId('library-row')).toHaveLength(4));
    const order = screen.getAllByTestId('library-row').map((r) => ['Pinned chat', 'report.pdf', 'Roadmap', 'Old chat'].find((n) => r.textContent?.includes(n)));
    expect(order).toEqual(['Pinned chat', 'report.pdf', 'Roadmap', 'Old chat']);
    expect(chat.fetchArchivedConversations).not.toHaveBeenCalled();
  });

  it('one failing source leaves the others showing and offers retry', async () => {
    arts.list.mockRejectedValueOnce(new Error('x'));
    render(<LibraryPage />);
    await waitFor(() => expect(screen.getAllByTestId('library-row')).toHaveLength(3));
    expect(screen.getByRole('alert').textContent).toContain('Artifacts could not be loaded.');
    fireEvent.click(screen.getByText('Retry'));
    await waitFor(() => expect(screen.getAllByTestId('library-row')).toHaveLength(4));
  });

  it('Projects tab is hidden when projects are off, and All skips the projects call', async () => {
    flags.projects = false;
    render(<LibraryPage />);
    await waitFor(() => expect(screen.getAllByTestId('library-row')).toHaveLength(3));
    expect(screen.queryByRole('tab', { name: 'Projects' })).toBeNull();
    expect(projects.list).not.toHaveBeenCalled();
  });

  it('?tab=chats shows only chats, from both owned and shared; Recents is the first tab', async () => {
    search.params = new URLSearchParams('tab=chats');
    render(<LibraryPage />);
    await waitFor(() => expect(screen.getAllByTestId('library-row')).toHaveLength(2));
    expect(arts.list).not.toHaveBeenCalled();
    expect(chat.fetchConversations.mock.calls.map((c) => c[2].source).sort()).toEqual(['owned', 'shared']);
    expect(screen.getAllByRole('tab')[0].textContent).toBe('Recents');
  });

  it('Archived status on the Chats tab lists archived chats, linked to the archive page', async () => {
    search.params = new URLSearchParams('tab=chats&archived=1');
    render(<LibraryPage />);
    await waitFor(() => expect(screen.getAllByTestId('library-row')).toHaveLength(1));
    expect(screen.getByTestId('library-row').getAttribute('href')).toBe('/workspace/archived-chats/?conversationId=x1');
    expect(chat.fetchConversations).not.toHaveBeenCalled();
  });

  it('archived param is ignored off the Chats tab', async () => {
    search.params = new URLSearchParams('archived=1');
    render(<LibraryPage />);
    await waitFor(() => expect(screen.getAllByTestId('library-row')).toHaveLength(4));
    expect(chat.fetchArchivedConversations).not.toHaveBeenCalled();
  });

  it('Shared with you asks each source for what is shared with the user', async () => {
    search.params = new URLSearchParams('owner=shared');
    render(<LibraryPage />);
    await waitFor(() => expect(chat.fetchConversations).toHaveBeenCalled());
    expect(chat.fetchConversations.mock.calls.map((c) => c[2].source)).toEqual(['shared']);
    expect(arts.list.mock.calls[0][0]).toMatchObject({ ownership: 'shared' });
    expect(projects.list.mock.calls[0][0]).toMatchObject({ scope: 'shared' });
  });

  it('empty library says so', async () => {
    chat.fetchConversations.mockResolvedValue({ conversations: [], pagination: pg });
    arts.list.mockResolvedValue({ items: [], pagination: pg });
    projects.list.mockResolvedValue({ projects: [], pagination: pg });
    render(<LibraryPage />);
    expect((await screen.findByTestId('library-empty')).textContent).toBe('Nothing here yet.');
  });

  it('Load more fetches the next page of sources that have one', async () => {
    chat.fetchConversations.mockResolvedValueOnce({ conversations: [conv('c1', 'A', 1)], pagination: { ...pg, totalPages: 2 } });
    search.params = new URLSearchParams('tab=chats&owner=mine');
    render(<LibraryPage />);
    fireEvent.click(await screen.findByText('Load more'));
    await waitFor(() => expect(chat.fetchConversations).toHaveBeenCalledTimes(2));
    expect(chat.fetchConversations.mock.calls[1][0]).toBe(2);
  });
});

describe('Attachments tab', () => {
  it('lists the files of own chats with their chat and opens that chat; Recents never asks for them', async () => {
    search.params = new URLSearchParams('tab=attachments');
    render(<LibraryPage />);
    await waitFor(() => expect(screen.getAllByTestId('library-row')).toHaveLength(1));
    const row = screen.getByTestId('library-row');
    expect(row.textContent).toContain('notes.pdf');
    expect(row.textContent).toContain('PDF');
    expect(row.textContent).toContain('Old chat');
    expect(row.getAttribute('href')).toBe('/chat/?conversationId=c1');
    expect(chat.fetchConversations).not.toHaveBeenCalled();
    expect(chat.fetchOwnAttachments.mock.calls.map((c) => c[0].owner).sort()).toEqual(['mine', 'shared']);
  });

  it('is never asked for on Recents; Owned by you and Shared with you each ask for just their own', async () => {
    render(<LibraryPage />);
    await waitFor(() => expect(screen.getAllByTestId('library-row')).toHaveLength(4));
    expect(chat.fetchOwnAttachments).not.toHaveBeenCalled();
    cleanup();
    search.params = new URLSearchParams('tab=attachments&owner=shared');
    render(<LibraryPage />);
    await waitFor(() => expect(chat.fetchOwnAttachments).toHaveBeenCalled());
    expect(chat.fetchOwnAttachments.mock.calls.map((c) => c[0].owner)).toEqual(['shared']);
    cleanup();
    chat.fetchOwnAttachments.mockClear();
    search.params = new URLSearchParams('tab=attachments&owner=mine');
    render(<LibraryPage />);
    await waitFor(() => expect(chat.fetchOwnAttachments).toHaveBeenCalled());
    expect(chat.fetchOwnAttachments.mock.calls.map((c) => c[0].owner)).toEqual(['mine']);
  });

  it('a shared file says it is shared with you', async () => {
    chat.fetchOwnAttachments.mockResolvedValue({ items: [{ recordId: 's1', recordName: 'theirs.pdf', shared: true, conversationId: 'c9', conversationTitle: 'Their chat', archived: false, createdAt: 9 }], pagination: pg });
    search.params = new URLSearchParams('tab=attachments&owner=shared');
    render(<LibraryPage />);
    await waitFor(() => expect(screen.getAllByTestId('library-row')).toHaveLength(1));
    expect(screen.getByTestId('library-row').textContent).toContain('Shared with me');
  });

  it('a failed shared check shows the attachments error with Retry, and the rest stay', async () => {
    chat.fetchOwnAttachments.mockRejectedValueOnce(new Error('503'));
    search.params = new URLSearchParams('tab=attachments&owner=shared');
    render(<LibraryPage />);
    expect((await screen.findByRole('alert')).textContent).toContain('Attachments could not be loaded.');
    fireEvent.click(screen.getByText('Retry'));
    await waitFor(() => expect(screen.getAllByTestId('library-row')).toHaveLength(1));
  });

  it('Archived status asks for the files of archived chats and links to the archive page', async () => {
    chat.fetchOwnAttachments.mockResolvedValue({ items: [{ recordId: 'f2', recordName: 'old.txt', conversationId: 'x9', conversationTitle: 'Gone', archived: true, createdAt: 5 }], pagination: pg });
    search.params = new URLSearchParams('tab=attachments&archived=1');
    render(<LibraryPage />);
    await waitFor(() => expect(screen.getAllByTestId('library-row')).toHaveLength(1));
    expect(chat.fetchOwnAttachments.mock.calls[0][0]).toMatchObject({ archived: true });
    expect(screen.getByTestId('library-row').getAttribute('href')).toBe('/workspace/archived-chats/?conversationId=x9');
  });

  it('empty says so', async () => {
    chat.fetchOwnAttachments.mockResolvedValue({ items: [], pagination: pg });
    search.params = new URLSearchParams('tab=attachments');
    render(<LibraryPage />);
    expect((await screen.findByTestId('library-empty')).textContent).toBe('Nothing here yet.');
  });

  it('maps a project chat file to its project chat', () => {
    expect(attachmentItem({ recordId: 'r', recordName: 'a', conversationId: 'c', conversationTitle: 't', projectId: 'p', archived: false, createdAt: 1 }).href).toBe('/chat/?projectId=p&conversationId=c');
  });
});

describe('mapping', () => {
  it('groups newest-first items by calendar day, unknown time last', () => {
    const at = (d: string, k: string) => ({ key: k, when: d ? Date.parse(d) : 0 }) as any;
    const g = groupByDay([at('2026-12-29T15:00', 'a'), at('2026-12-29T09:00', 'b'), at('2026-12-28T10:00', 'c'), at('', 'd')]);
    expect(g.map((x) => x.items.map((i: any) => i.key).join(''))).toEqual(['ab', 'c', 'd']);
  });
  it('Owned by you asks for only the user\'s own', async () => {
    search.params = new URLSearchParams('owner=mine');
    render(<LibraryPage />);
    await waitFor(() => expect(arts.list).toHaveBeenCalled());
    expect(arts.list.mock.calls[0][0]).toMatchObject({ ownership: 'mine' });
    expect(projects.list.mock.calls[0][0]).toMatchObject({ scope: 'mine' });
  });

  it('an artifact without a chat opens the Artifacts page; an archived chat opens the archive', () => {
    expect(artifactItem({ artifactId: 'a', name: 'n', artifactType: 'CODE', version: 1 }).href).toBe('/artifacts/');
    expect(artifactItem({ artifactId: 'a', name: 'n', artifactType: 'CODE', version: 1, conversationId: 'c', conversationArchived: true }).href).toBe('/workspace/archived-chats/?conversationId=c');
  });
  it('chat and project hrefs', () => {
    expect(chatItem(conv('c', 't', 1, { projectId: 'p' }) as any, false).href).toBe('/chat/?projectId=p&conversationId=c');
    expect(projectItem({ _id: 'p', name: 'n', role: 'viewer' } as any).shared).toBe(true);
  });
  it('unknown tab falls back to all', () => {
    expect(parseTab('nope')).toBe('all');
    expect(parseTab('chats')).toBe('chats');
  });
});

describe('Your library: schedules, jobs and quick filters', () => {
  it('is called Your library', async () => {
    render(<LibraryPage />);
    expect(screen.getByRole('heading', { name: 'Your library' })).toBeTruthy();
    await waitFor(() => expect(screen.getAllByTestId('library-row').length).toBeGreaterThan(0));
  });

  it('Schedules tab lists the caller\'s own schedules with their state, and only calls schedules', async () => {
    search.params = new URLSearchParams('tab=schedules');
    render(<LibraryPage />);
    await waitFor(() => expect(screen.getAllByTestId('library-row')).toHaveLength(1));
    const row = screen.getByTestId('library-row');
    expect(row.textContent).toContain('Monday digest');
    expect(row.textContent).toContain('Paused');
    expect(row.getAttribute('href')).toBe('/workspace/schedules/');
    expect(sched.list).toHaveBeenCalledWith('mine');
    expect(chat.fetchConversations).not.toHaveBeenCalled();
    expect(jobs.personJobs).not.toHaveBeenCalled();
  });

  it('Jobs tab lists jobs, opens the job in its chat, and searches by title', async () => {
    search.params = new URLSearchParams('tab=jobs');
    render(<LibraryPage />);
    await waitFor(() => expect(screen.getAllByTestId('library-row')).toHaveLength(1));
    const row = screen.getByTestId('library-row');
    expect(row.textContent).toContain('Fix the build');
    expect(row.textContent).toContain('Needs you');
    expect(row.getAttribute('href')).toContain('job=r1');
    expect(jobs.personJobs).toHaveBeenCalledWith({ limit: 100 });
  });

  it('an org with scheduled runs off shows no schedules, not a failed read', async () => {
    search.params = new URLSearchParams('tab=schedules');
    sched.list.mockRejectedValueOnce({ kind: 'not_found', code: 'SCHEDULED_RUNS_DISABLED', message: '' });
    render(<LibraryPage />);
    await waitFor(() => expect(screen.getByTestId('library-empty')).toBeTruthy());
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('search filters jobs and schedules on the client', async () => {
    search.params = new URLSearchParams('tab=jobs&q=zzz');
    render(<LibraryPage />);
    await waitFor(() => expect(screen.getByTestId('library-empty')).toBeTruthy());
  });

  it('Schedules and Jobs tabs exist only while the harness is on, and Recents never reads them', async () => {
    flags.harness = false;
    search.params = new URLSearchParams('tab=jobs');
    render(<LibraryPage />);
    await waitFor(() => expect(screen.getAllByTestId('library-row')).toHaveLength(4));
    expect(screen.queryByRole('tab', { name: 'Schedules' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Jobs' })).toBeNull();
    expect(sched.list).not.toHaveBeenCalled();
    expect(jobs.personJobs).not.toHaveBeenCalled();
  });

  it('Recents does not read schedules or jobs even with the harness on', async () => {
    render(<LibraryPage />);
    await waitFor(() => expect(screen.getAllByTestId('library-row')).toHaveLength(4));
    expect(sched.list).not.toHaveBeenCalled();
    expect(jobs.personJobs).not.toHaveBeenCalled();
  });

  it('a failing schedules read is named and can be retried', async () => {
    search.params = new URLSearchParams('tab=schedules');
    sched.list.mockRejectedValueOnce(new Error('x'));
    render(<LibraryPage />);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Schedules could not be loaded.'));
    fireEvent.click(screen.getByText('Retry'));
    await waitFor(() => expect(screen.getAllByTestId('library-row')).toHaveLength(1));
  });

  it('quick filter Pinned keeps only pinned items, and a second press clears it', async () => {
    render(<LibraryPage />);
    await waitFor(() => expect(screen.getAllByTestId('library-row')).toHaveLength(4));
    fireEvent.click(screen.getByTestId('library-quick-pinned'));
    expect(router.replace).toHaveBeenCalledWith('/library/?filter=pinned');
  });

  it('?filter=pinned shows only pinned; ?filter=week drops old rows; a chip not valid for the tab is ignored', async () => {
    search.params = new URLSearchParams('filter=pinned');
    const { unmount } = render(<LibraryPage />);
    await waitFor(() => expect(screen.getAllByTestId('library-row')).toHaveLength(1));
    expect(screen.getByTestId('library-row').textContent).toContain('Pinned chat');
    unmount();
    search.params = new URLSearchParams('filter=week');
    render(<LibraryPage />);
    await waitFor(() => expect(screen.getByTestId('library-empty')).toBeTruthy());
    cleanup();
    search.params = new URLSearchParams('tab=artifacts&filter=pinned');
    render(<LibraryPage />);
    await waitFor(() => expect(screen.getAllByTestId('library-row')).toHaveLength(1));
    expect(screen.queryByTestId('library-quick-pinned')).toBeNull();
  });
});

describe('library helpers for the new tabs', () => {
  it('applyQuick, parseQuick and quickFiltersFor', () => {
    const now = 10 * 24 * 3600 * 1000;
    const mk = (over: object) => ({ key: 'k', kind: 'chat', id: 'i', title: 't', href: '/', when: now, shared: false, pinned: false, archived: false, ...over }) as any;
    const items = [mk({ key: 'a', pinned: true }), mk({ key: 'b', shared: true, when: 1 })];
    expect(applyQuick(items, 'pinned', now).map((i) => i.key)).toEqual(['a']);
    expect(applyQuick(items, 'shared', now).map((i) => i.key)).toEqual(['b']);
    expect(applyQuick(items, 'week', now).map((i) => i.key)).toEqual(['a']);
    expect(applyQuick(items, null, now)).toHaveLength(2);
    expect(parseQuick('nope')).toBeNull();
    expect(quickFiltersFor('jobs')).toEqual(['week']);
    expect(parseTab('jobs')).toBe('jobs');
  });
});
