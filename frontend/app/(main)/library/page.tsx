'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Button, DropdownMenu, Flex, Heading, Text, TextField } from '@radix-ui/themes';
import { useTranslation } from 'react-i18next';
import { MaterialIcon } from '@/app/components/ui/MaterialIcon';
import { useFeatureFlagsStore, selectAgentHarnessOn, selectProjectsEnabled } from '@/lib/store/feature-flags-store';
import { LibraryList } from './components/library-list';
import { HARNESS_TABS, LIBRARY_TABS, OWNERS, applyQuick, parseOwner, parseQuick, parseTab, quickFiltersFor } from './types';
import { useLibrary } from './use-library';

function LibraryContent() {
  const { t } = useTranslation();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const projectsEnabled = useFeatureFlagsStore(selectProjectsEnabled);
  const harnessOn = useFeatureFlagsStore(selectAgentHarnessOn);
  const tabs = LIBRARY_TABS.filter((tab) => (tab !== 'projects' || projectsEnabled) && (harnessOn || !HARNESS_TABS.includes(tab)));
  const parsed = parseTab(params.get('tab'));
  const tab = tabs.includes(parsed) ? parsed : 'all';
  const owner = parseOwner(params.get('owner'));
  const ownOnly = HARNESS_TABS.includes(tab);
  const quickOptions = quickFiltersFor(tab);
  const parsedQuick = parseQuick(params.get('filter'));
  const quick = parsedQuick && quickOptions.includes(parsedQuick) ? parsedQuick : null;
  const archived = (tab === 'chats' || tab === 'attachments') && params.get('archived') === '1';
  const [search, setSearch] = useState(params.get('q') ?? '');

  const setParams = useCallback(
    (patch: Record<string, string | null>) => {
      const next = new URLSearchParams(params.toString());
      Object.entries(patch).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname);
    },
    [params, pathname, router],
  );

  useEffect(() => {
    const id = setTimeout(() => {
      if ((params.get('q') ?? '') !== search) setParams({ q: search || null });
    }, 300);
    return () => clearTimeout(id);
  }, [search, params, setParams]);

  const lib = useLibrary(tab, { search: params.get('q') ?? '', owner, archived }, projectsEnabled);
  const filtered = Boolean(params.get('q')) || owner !== 'anyone' || archived || quick !== null;
  const shown = applyQuick(lib.items, quick);
  const menu = (label: string, testId: string, children: React.ReactNode, disabled = false) => (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger disabled={disabled}>
        <Button size="2" variant="soft" color="gray" data-testid={testId} style={{ minHeight: 44 }}>
          {label}
          <DropdownMenu.TriggerIcon />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Content>{children}</DropdownMenu.Content>
    </DropdownMenu.Root>
  );

  return (
    <Flex direction="column" gap="3" style={{ height: '100%', minHeight: 0, overflowY: 'auto', padding: 'var(--space-4)', maxWidth: 880, width: '100%', margin: '0 auto' }}>
      <Flex align="center" justify="between" gap="3" wrap="wrap">
        <Heading size="5">{t('library.title')}</Heading>
        <Flex gap="2" wrap="wrap">
          {menu(
            t(`library.owner.${owner}`),
            'library-owner',
            OWNERS.map((o) => (
              <DropdownMenu.CheckboxItem key={o} checked={owner === o} onCheckedChange={() => setParams({ owner: o === 'anyone' ? null : o })}>
                {t(`library.owner.${o}`)}
              </DropdownMenu.CheckboxItem>
            )),
            archived || ownOnly,
          )}
          {(tab === 'chats' || tab === 'attachments') &&
            menu(
              archived ? t('library.status.archived') : t('library.status.active'),
              'library-status',
              (['active', 'archived'] as const).map((st) => (
                <DropdownMenu.CheckboxItem key={st} checked={(st === 'archived') === archived} onCheckedChange={() => setParams({ archived: st === 'archived' ? '1' : null })}>
                  {t(`library.status.${st}`)}
                </DropdownMenu.CheckboxItem>
              )),
            )}
          {menu(
            t('library.new'),
            'library-new',
            <>
              <DropdownMenu.Item onSelect={() => router.push('/chat/')}>{t('library.newChat')}</DropdownMenu.Item>
              {projectsEnabled && (
                <DropdownMenu.Item onSelect={() => router.push('/projects/')}>{t('library.newProject')}</DropdownMenu.Item>
              )}
            </>,
          )}
        </Flex>
      </Flex>
      <TextField.Root
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder={t('library.search')}
        aria-label={t('library.search')}
        size="3"
      >
        <TextField.Slot>
          <MaterialIcon name="search" size={18} />
        </TextField.Slot>
      </TextField.Root>
      <Flex gap="2" wrap="wrap" role="tablist" aria-label={t('library.title')}>
        {tabs.map((id) => (
          <Button
            key={id}
            role="tab"
            aria-selected={tab === id}
            size="2"
            variant={tab === id ? 'solid' : 'soft'}
            color="gray"
            style={{ minHeight: 44 }}
            onClick={() => setParams({ tab: id === 'all' ? null : id, archived: null, filter: null })}
          >
            {t(`library.tab.${id}`)}
          </Button>
        ))}
      </Flex>
      <Flex gap="2" wrap="wrap" role="group" aria-label={t('library.quickFilters')}>
        {quickOptions.map((q) => (
          <Button
            key={q}
            size="1"
            variant={quick === q ? 'solid' : 'soft'}
            color="gray"
            aria-pressed={quick === q}
            data-testid={`library-quick-${q}`}
            style={{ minHeight: 44 }}
            onClick={() => setParams({ filter: quick === q ? null : q })}
          >
            {t(`library.quick.${q}`)}
          </Button>
        ))}
      </Flex>
      {lib.failed.length > 0 && (
        <Flex align="center" gap="3" role="alert">
          <Text size="2" color="red">
            {lib.failed.map((k) => t(`library.loadFailed.${k}`)).join(' ')}
          </Text>
          <Button size="1" variant="soft" onClick={lib.retry}>
            {t('library.retry')}
          </Button>
        </Flex>
      )}
      {lib.loading ? (
        <Text size="2" color="gray">
          {t('library.loading')}
        </Text>
      ) : shown.length === 0 && lib.failed.length === 0 ? (
        <Text size="2" color="gray" data-testid="library-empty">
          {filtered ? t('library.noMatches') : t('library.empty')}
        </Text>
      ) : (
        <LibraryList items={shown} showPinned={(tab === 'all' || tab === 'chats') && !filtered} />
      )}
      {lib.hasMore && !lib.loading && (
        <Button variant="soft" color="gray" loading={lib.loadingMore} onClick={() => void lib.loadMore()} style={{ alignSelf: 'center' }}>
          {t('library.loadMore')}
        </Button>
      )}
    </Flex>
  );
}

export default function LibraryPage() {
  return (
    <Suspense>
      <LibraryContent />
    </Suspense>
  );
}
