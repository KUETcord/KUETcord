import { request } from './api';
import type {
  NotificationMode,
  NotificationPage,
  NotificationPreference,
  UnreadCount,
} from '../types/notifications';

/** REST side of Member B's Notification Center. Live pushes arrive on /user/queue/notifications. */
export const notificationsApi = {
  inbox(params: { cursor?: number | null; limit?: number; unreadOnly?: boolean } = {}): Promise<NotificationPage> {
    const qs = new URLSearchParams({ limit: String(params.limit ?? 20) });
    if (params.cursor != null) qs.set('cursor', String(params.cursor));
    if (params.unreadOnly) qs.set('unreadOnly', 'true');
    return request<NotificationPage>(`/notifications?${qs.toString()}`);
  },

  unreadCount(): Promise<UnreadCount> {
    return request<UnreadCount>('/notifications/unread-count');
  },

  markRead(id: number): Promise<UnreadCount> {
    return request<UnreadCount>(`/notifications/${id}/read`, { method: 'POST' });
  },

  markAllRead(): Promise<UnreadCount> {
    return request<UnreadCount>('/notifications/read-all', { method: 'POST' });
  },

  myPreferences(): Promise<NotificationPreference[]> {
    return request<NotificationPreference[]>('/notifications/preferences');
  },

  getPreference(conversationId: number): Promise<NotificationPreference> {
    return request<NotificationPreference>(`/conversations/${conversationId}/notification-preference`);
  },

  setPreference(conversationId: number, mode: NotificationMode, muteUntil?: string | null): Promise<NotificationPreference> {
    return request<NotificationPreference>(`/conversations/${conversationId}/notification-preference`, {
      method: 'PUT',
      body: JSON.stringify(muteUntil ? { mode, muteUntil } : { mode }),
    });
  },
};
