/** Mirrors backend DTOs in com.kuetcord.notifications.dto (Member B). */

export type NotificationMode = 'ALL_MESSAGES' | 'MENTIONS_ONLY' | 'MUTED';

export type NotificationTargetType = 'CONVERSATION' | 'PLAYGROUND' | 'STUDY_CIRCLE' | 'CT_EVENT' | string;

/** One inbox entry; also the payload pushed on /user/queue/notifications. */
export interface NotificationItem {
  id: number;
  type: string;
  title: string;
  preview: string | null;
  targetType: NotificationTargetType;
  targetId: number;
  createdAt: string;
  readAt: string | null;
  read: boolean;
}

export interface NotificationPage {
  notifications: NotificationItem[];
  nextCursor: number | null;
  hasMore: boolean;
  unreadCount: number;
}

export interface UnreadCount {
  unreadCount: number;
  updated: number;
}

export interface NotificationPreference {
  conversationId: number;
  mode: NotificationMode;
  muteUntil: string | null;
  effectiveMode: NotificationMode;
  defaultMode: NotificationMode;
  explicit: boolean;
}

export interface UserSearchResult {
  id: number;
  displayName: string;
  username: string | null;
  department: string | null;
  batch: string | null;
  avatarUrl: string | null;
}
