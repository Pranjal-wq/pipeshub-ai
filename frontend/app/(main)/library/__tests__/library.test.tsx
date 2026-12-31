import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Theme } from '@radix-ui/themes';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

import '@/lib/__tests__/test-i18n';

const router = { replace: vi.fn(), push: vi.fn() };
const search = { params: new URLSearchParams() };
const flags = vi.hoisted(() => ({ projects: true }));
const chat = vi.hoisted(() => ({ fetchConversations: vi.fn(), fetchArchivedConversations: vi.fn(), searchArchivedConversations: vi.fn() }));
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
}));
vi.mock('../../chat/api', () => ({ ChatApi: chat }));
vi.mock('../../artifacts/api', () => ({ ArtifactsApi: arts }));
vi.mock('../../chat/project-api', () => ({ ProjectApi: projects }));

import Page from '../page';
const LibraryPage = () => (
  <Theme>
    <Page />
  </Theme>
);
import { artifactItem, chatItem, projectItem } from '../api';
import { groupByDay } from '../components/library-list';
import { parseTab } from '../types';

const pg = { page: 1, limit: 20, totalCount: 1, totalPages: 1 };
const conv = (id: string, title: string, at: number, extra = {}) => ({ id, title, lastActivityAt: at, isShared: false, sharedWith: [], createdAt: '', updatedAt: '', ...extra });

beforeEach(() => {
  search.params = new URLSearchParams();
  flags.projects = true;
  chat.fetchConversations.mockResolvedValue({ conversations: [conv('c1', 'Old chat', 100), conv('c2', 'Pinned chat', 50, { isPinned: true })], pagination: pg });
  arts.list.mockResolvedValue({ items: [{ artifactId: 'a1', name: 'report.pdf', artifactType: 'DOCUMENT', version: 1, updatedAt: 300, conversationId: 'c1' }], pagination: pg });
  projects.list.mockResolvedValue({ projects: [{ _id: 'p1', name: 'Roadmap', role: 'owner', isPinned: false, isArchived: false, lastActivityAt: 200 }], pagination: pg });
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
