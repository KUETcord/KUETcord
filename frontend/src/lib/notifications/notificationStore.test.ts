import { describe, expect, it } from 'vitest';
import type { NotificationItem } from '../../types/notifications';
import { badgeLabel, initialNotificationState, notificationHref, notificationReducer } from './notificationStore';

function item(id: number, overrides: Partial<NotificationItem> = {}): NotificationItem {
  return {
    id,
    type: 'MESSAGE',
    title: `Notification ${id}`,
    preview: null,
    targetType: 'CONVERSATION',
    targetId: 7,
    createdAt: new Date(1_764_000_000_000 + id * 1000).toISOString(),
    readAt: null,
    read: false,
    ...overrides,
  };
}

const page = (ids: number[], unreadCount: number, hasMore = false) => ({
  notifications: ids.map((id) => item(id)),
  nextCursor: hasMore ? ids[ids.length - 1] : null,
  hasMore,
  unreadCount,
});

describe('notificationReducer', () => {
  it('keeps newest first and never duplicates across pages and live pushes', () => {
    let state = notificationReducer(initialNotificationState, { type: 'PAGE_LOADED', page: page([5, 4], 4, true), append: false });
    state = notificationReducer(state, { type: 'PUSHED', item: item(6) });
    state = notificationReducer(state, { type: 'PUSHED', item: item(6) }); // duplicate push after a reconnect
    state = notificationReducer(state, { type: 'PAGE_LOADED', page: page([4, 3], 5), append: true });

    expect(state.items.map((i) => i.id)).toEqual([6, 5, 4, 3]);
    expect(state.unreadCount).toBe(5);
    expect(state.hasMore).toBe(false);
  });

  it('a push that lands while the first page is loading is kept and counted', () => {
    let state = notificationReducer(initialNotificationState, { type: 'PUSHED', item: item(10) });
    state = notificationReducer(state, { type: 'PAGE_LOADED', page: page([9, 8], 2), append: false });

    expect(state.items.map((i) => i.id)).toEqual([10, 9, 8]);
    expect(state.unreadCount).toBe(3);
  });

  it('mark one read is idempotent; mark all zeroes the badge; a reload never resurrects unread', () => {
    let state = notificationReducer(initialNotificationState, { type: 'PAGE_LOADED', page: page([3, 2, 1], 3), append: false });
    state = notificationReducer(state, { type: 'MARKED_READ', id: 2, at: '2026-11-29T10:00:00Z' });
    state = notificationReducer(state, { type: 'MARKED_READ', id: 2, at: '2026-11-29T10:00:01Z' });
    expect(state.unreadCount).toBe(2);
    expect(state.items.find((i) => i.id === 2)?.read).toBe(true);

    state = notificationReducer(state, { type: 'PAGE_LOADED', page: page([2, 1], 2), append: true }); // stale page
    expect(state.items.find((i) => i.id === 2)?.read).toBe(true);

    state = notificationReducer(state, { type: 'ALL_MARKED_READ', at: '2026-11-29T10:01:00Z' });
    expect(state.unreadCount).toBe(0);
    expect(state.items.every((i) => i.read)).toBe(true);
  });

  it('RESTORE rolls back an optimistic mark-all after a server error', () => {
    const before = notificationReducer(initialNotificationState, { type: 'PAGE_LOADED', page: page([2, 1], 2), append: false });
    const optimistic = notificationReducer(before, { type: 'ALL_MARKED_READ', at: 'now' });
    expect(notificationReducer(optimistic, { type: 'RESTORE', state: before })).toBe(before);
  });
});

describe('badge and links', () => {
  it('caps the badge at 99+', () => {
    expect(badgeLabel(0)).toBe('0');
    expect(badgeLabel(99)).toBe('99');
    expect(badgeLabel(100)).toBe('99+');
    expect(badgeLabel(1_284)).toBe('99+');
  });

  it('routes each target type to its module', () => {
    expect(notificationHref({ targetType: 'CONVERSATION', targetId: 12 })).toBe('/messaging?c=12');
    expect(notificationHref({ targetType: 'PLAYGROUND', targetId: 3 })).toBe('/playgrounds/3');
    expect(notificationHref({ targetType: 'STUDY_CIRCLE', targetId: 4 })).toBe('/study-circles/4');
    expect(notificationHref({ targetType: 'CT_EVENT', targetId: 9 })).toBe('/ct-hub');
    expect(notificationHref({ targetType: 'ASSIGNMENT', targetId: 7 })).toBe('/assignments?focus=7');
    expect(notificationHref({ targetType: 'PRESENTATION', targetId: 8 })).toBe('/presentations?focus=8');
  });
});
