'use client';

import Link from 'next/link';
import { Flex, Text } from '@radix-ui/themes';
import { useTranslation } from 'react-i18next';
import { MaterialIcon } from '@/app/components/ui/MaterialIcon';
import { formatRelativeTime } from '@/lib/utils/formatters';
import type { LibraryItem, LibraryKind } from '../types';

const dayStart = (ms: number) => {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/** Items are already newest first, so a new group starts whenever the calendar day changes. */
export function groupByDay(items: LibraryItem[]): { day: number; items: LibraryItem[] }[] {
  const groups: { day: number; items: LibraryItem[] }[] = [];
  for (const item of items) {
    const day = item.when ? dayStart(item.when) : 0;
    const last = groups[groups.length - 1];
    if (last && last.day === day) last.items.push(item);
    else groups.push({ day, items: [item] });
  }
  return groups;
}

const ICON: Record<LibraryKind, string> = { chat: 'chat_bubble', artifact: 'attachment', project: 'files', attachment: 'attach_file', schedule: 'schedule', job: 'work_history' };

function Row({ item }: { item: LibraryItem }) {
  const { t } = useTranslation();
  const kindLabel = t(`library.kind.${item.kind}`);
  const typeLabel = item.artifactType
    ? item.kind === 'artifact'
      ? t(`artifacts.types.${item.artifactType}`, { defaultValue: item.artifactType })
      : item.artifactType
    : '';
  const meta = [
    typeLabel || kindLabel,
    item.sourceTitle,
    item.state ? t(`library.state.${item.state}`) : '',
    item.shared ? t('library.shared') : '',
    item.when ? formatRelativeTime(item.when) : '',
  ].filter(Boolean);
  return (
    <Link
      href={item.href}
      data-testid="library-row"
      style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', minHeight: 44, padding: 'var(--space-2) var(--space-3)', borderRadius: 'var(--radius-2)', color: 'inherit', textDecoration: 'none' }}
    >
      <MaterialIcon name={ICON[item.kind]} size={20} color="var(--slate-11)" />
      <Flex direction="column" style={{ minWidth: 0, flex: 1 }}>
        <Text size="2" weight="medium" truncate>
          {item.title}
        </Text>
        <Text size="1" color="gray" truncate>
          {meta.join(' · ')}
        </Text>
      </Flex>
    </Link>
  );
}

function Section({ title, items }: { title: string; items: LibraryItem[] }) {
  if (items.length === 0) return null;
  return (
    <Flex direction="column" gap="1" role="group" aria-label={title}>
      <Text size="1" weight="medium" color="gray" style={{ padding: '0 var(--space-3)' }}>
        {title}
      </Text>
      {items.map((i) => (
        <Row key={i.key} item={i} />
      ))}
    </Flex>
  );
}

/** Pinned items sit on top when `showPinned`; they are only the ones in the loaded pages. */
export function LibraryList({ items, showPinned }: { items: LibraryItem[]; showPinned: boolean }) {
  const { t, i18n } = useTranslation();
  const pinned = showPinned ? items.filter((i) => i.pinned) : [];
  const rest = showPinned ? items.filter((i) => !i.pinned) : items;
  const today = dayStart(Date.now());
  const label = (day: number) => {
    if (!day) return t('library.earlier');
    if (day === today) return t('library.today');
    if (day === dayStart(today - 1)) return t('library.yesterday');
    return new Date(day).toLocaleDateString(i18n.language, { weekday: 'long', month: 'short', day: 'numeric' });
  };
  return (
    <Flex direction="column" gap="4">
      <Section title={t('library.pinned')} items={pinned} />
      {groupByDay(rest).map((g) => (
        <Section key={g.day} title={label(g.day)} items={g.items} />
      ))}
    </Flex>
  );
}
