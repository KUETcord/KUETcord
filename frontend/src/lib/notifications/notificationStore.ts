import type { NotificationItem, NotificationPage } from '../../types/notifications';

/**
 * Pure reducer for the bell. Pages, live pushes and optimistic read marks can arrive in any order:
 * items are keyed by id (never duplicated) and always kept newest first.
 */
export interface NotificationState {
  items: NotificationItem[];
  unreadCount: number;
  nextCursor: number | null;
  hasMore: boolean;
  loaded: boolean;
}

export type NotificationAction =
  | { type: 'PAGE_LOADED'; page: NotificationPage; append: boolean }
  | { type: 'PUSHED'; item: NotificationItem }
  | { type: 'MARKED_READ'; id: number; at: string }
  | { type: 'ALL_MARKED_READ'; at: string }
  | { type: 'UNREAD_COUNT'; unreadCount: number }
  /** Roll back an optimistic mark when the server refused it. */
  | { type: 'RESTORE'; state: NotificationState };

export const initialNotificationState: NotificationState = {
  items: [],
  unreadCount: 0,
  nextCursor: null,
  hasMore: false,
  loaded: false,
};

function mergeNewestFirst(existing: NotificationItem[], incoming: NotificationItem[]): NotificationItem[] {
  const byId = new Map<number, NotificationItem>();
  for (const item of existing) byId.set(item.id, item);
  for (const item of incoming) {
    const current = byId.get(item.id);
    // Never resurrect "unread" for something already read locally.
    byId.set(item.id, current?.read && !item.read ? { ...item, read: true, readAt: current.readAt } : item);
  }
  return [...byId.values()].sort((a, b) => b.id - a.id);
}

export function notificationReducer(state: NotificationState, action: NotificationAction): NotificationState {
  switch (action.type) {
    case 'PAGE_LOADED': {
      // A fresh first page replaces the list, except pushes newer than anything the server returned
      // (they arrived while the request was in flight and are not counted in page.unreadCount).
      const newestInPage = action.page.notifications[0]?.id ?? 0;
      const kept = action.append ? state.items : state.items.filter((i) => i.id > newestInPage);
      const lateUnread = action.append ? 0 : kept.filter((i) => !i.read).length;
      return {
        items: mergeNewestFirst(kept, action.page.notifications),
        unreadCount: action.page.unreadCount + lateUnread,
        nextCursor: action.page.nextCursor,
        hasMore: action.page.hasMore,
        loaded: true,
      };
    }
    case 'PUSHED': {
      if (state.items.some((i) => i.id === action.item.id)) return state;
      return {
        ...state,
        items: mergeNewestFirst(state.items, [action.item]),
        unreadCount: state.unreadCount + (action.item.read ? 0 : 1),
      };
    }
    case 'MARKED_READ': {
      const target = state.items.find((i) => i.id === action.id);
      if (!target || target.read) return state;
      return {
        ...state,
        items: state.items.map((i) => (i.id === action.id ? { ...i, read: true, readAt: action.at } : i)),
        unreadCount: Math.max(0, state.unreadCount - 1),
      };
    }
    case 'ALL_MARKED_READ':
      return {
        ...state,
        items: state.items.map((i) => (i.read ? i : { ...i, read: true, readAt: action.at })),
        unreadCount: 0,
      };
    case 'UNREAD_COUNT':
      return { ...state, unreadCount: action.unreadCount };
    case 'RESTORE':
      return action.state;
    default:
      return state;
  }
}

/** Badge text: exact up to 99, then "99+". */
export function badgeLabel(count: number): string {
  return count > 99 ? '99+' : String(count);
}

/** Where clicking a notification should take the user. */
export function notificationHref(item: Pick<NotificationItem, 'targetType' | 'targetId'>): string {
  switch (item.targetType) {
    case 'CONVERSATION':
      return `/messaging?c=${item.targetId}`;
    case 'PLAYGROUND':
      return `/playgrounds/${item.targetId}`;
    case 'STUDY_CIRCLE':
      return `/study-circles/${item.targetId}`;
    case 'PROJECT':
      return `/course-projects?focus=${item.targetId}`;
    case 'ASSIGNMENT':
      return `/assignments?focus=${item.targetId}`;
    case 'PRESENTATION':
      return `/presentations?focus=${item.targetId}`;
    case 'CT_EVENT':
      return '/ct-hub';
    default:
      return '/';
  }
}
