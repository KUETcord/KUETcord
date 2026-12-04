import { useCallback, useEffect, useReducer, useRef } from 'react';
import { toast } from 'sonner';
import { useRealtime } from '../context/RealtimeContext';
import { buildNotificationFixture } from '../fixtures/notificationFixtures';
import { isDemoModeEnabled } from '../lib/demoMode';
import { notificationsApi } from '../lib/notificationsApi';
import {
  initialNotificationState,
  notificationReducer,
  type NotificationState,
} from '../lib/notifications/notificationStore';
import type { NotificationItem } from '../types/notifications';

export const NOTIFICATION_QUEUE = '/user/queue/notifications';
const PAGE_SIZE = 20;

interface Options {
  /** Demo fixture selector (the `?data=` value), used only when there is no live connection. */
  demoData: string;
  /** Return true to skip the toast, e.g. the user is already looking at that conversation. */
  isAlreadyVisible?: (item: NotificationItem) => boolean;
}

/**
 * Notification Center state for the bell.
 * Live: first page over REST, then pushes on /user/queue/notifications (Sonner toast per new item);
 * after every reconnect the first page is reloaded so pushes missed while offline still appear.
 * Read marks are optimistic and roll back with a toast if the server refuses them.
 * Demo (no session, demo mode enabled): a local fixture inbox with the same behaviour.
 */
export function useNotifications({ demoData, isAlreadyVisible }: Options) {
  const { client } = useRealtime();
  const live = client != null;
  const [state, dispatch] = useReducer(notificationReducer, initialNotificationState);
  const stateRef = useRef<NotificationState>(state);
  stateRef.current = state;
  const visibleRef = useRef(isAlreadyVisible);
  visibleRef.current = isAlreadyVisible;

  const loadFirstPage = useCallback(() => {
    if (!live) return;
    notificationsApi
      .inbox({ limit: PAGE_SIZE })
      .then((page) => dispatch({ type: 'PAGE_LOADED', page, append: false }))
      .catch(() => toast.error('Could not load notifications'));
  }, [live]);

  useEffect(() => {
    if (!client) {
      dispatch({ type: 'RESTORE', state: initialNotificationState });
      // The fixture inbox is a preview aid only; production shows an empty bell until connected.
      if (isDemoModeEnabled()) {
        dispatch({ type: 'PAGE_LOADED', page: buildNotificationFixture(demoData), append: false });
      }
      return undefined;
    }
    dispatch({ type: 'RESTORE', state: initialNotificationState });
    loadFirstPage();
    const offPush = client.subscribe<NotificationItem>(NOTIFICATION_QUEUE, (item) => {
      const isNew = !stateRef.current.items.some((existing) => existing.id === item.id);
      dispatch({ type: 'PUSHED', item });
      if (isNew && !visibleRef.current?.(item)) {
        toast.info(item.title, { description: item.preview ?? undefined });
      }
    });
    const offReconnect = client.onReconnect(loadFirstPage);
    return () => {
      offPush();
      offReconnect();
    };
  }, [client, demoData, loadFirstPage]);

  const loadMore = useCallback(() => {
    const { hasMore, nextCursor } = stateRef.current;
    if (!live || !hasMore || nextCursor == null) return;
    notificationsApi
      .inbox({ cursor: nextCursor, limit: PAGE_SIZE })
      .then((page) => dispatch({ type: 'PAGE_LOADED', page, append: true }))
      .catch(() => toast.error('Could not load older notifications'));
  }, [live]);

  const markRead = useCallback(
    (id: number) => {
      const before = stateRef.current;
      dispatch({ type: 'MARKED_READ', id, at: new Date().toISOString() });
      if (!live) return;
      notificationsApi
        .markRead(id)
        .then((res) => dispatch({ type: 'UNREAD_COUNT', unreadCount: res.unreadCount }))
        .catch(() => {
          dispatch({ type: 'RESTORE', state: before });
          toast.error('Could not mark the notification as read');
        });
    },
    [live],
  );

  const markAllRead = useCallback(() => {
    const before = stateRef.current;
    if (before.unreadCount === 0) return;
    dispatch({ type: 'ALL_MARKED_READ', at: new Date().toISOString() });
    if (!live) return;
    notificationsApi.markAllRead().catch(() => {
      dispatch({ type: 'RESTORE', state: before });
      toast.error('Could not mark all notifications as read');
    });
  }, [live]);

  return { state, live, loadMore, markRead, markAllRead };
}
