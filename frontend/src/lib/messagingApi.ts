import { request } from './api';
import type {
  ConversationDetail,
  ConversationSummary,
  MessagePage,
  PresenceEvent,
  PublicUserProfile,
  ReadState,
  SyncResponse,
} from '../types/messaging';
import type { UserSearchResult } from '../types/notifications';

/** REST side of Member B's messaging module. Sending itself happens over STOMP. */
export const messagingApi = {
  listConversations(): Promise<ConversationSummary[]> {
    return request<ConversationSummary[]>('/conversations');
  },

  getConversation(id: number): Promise<ConversationDetail> {
    return request<ConversationDetail>(`/conversations/${id}`);
  },

  openDirect(userId: number): Promise<ConversationDetail> {
    return request<ConversationDetail>('/conversations/direct', {
      method: 'POST',
      body: JSON.stringify({ userId }),
    });
  },

  history(id: number, cursor?: number | null, limit = 30): Promise<MessagePage> {
    const qs = new URLSearchParams({ limit: String(limit) });
    if (cursor != null) qs.set('cursor', String(cursor));
    return request<MessagePage>(`/conversations/${id}/messages?${qs.toString()}`);
  },

  sync(id: number, afterMessageId: number, limit = 50): Promise<SyncResponse> {
    const qs = new URLSearchParams({ afterMessageId: String(afterMessageId), limit: String(limit) });
    return request<SyncResponse>(`/conversations/${id}/sync?${qs.toString()}`);
  },

  markRead(id: number, lastReadMessageId: number): Promise<ReadState> {
    return request<ReadState>(`/conversations/${id}/read-state`, {
      method: 'POST',
      body: JSON.stringify({ lastReadMessageId }),
    });
  },

  /** People picker (min 2 chars). Only active, verified users; never yourself. */
  searchUsers(q: string, limit = 10): Promise<UserSearchResult[]> {
    const qs = new URLSearchParams({ q, limit: String(limit) });
    return request<UserSearchResult[]>(`/users/search?${qs.toString()}`);
  },

  getUserProfile(userId: number): Promise<PublicUserProfile> {
    return request<PublicUserProfile>(`/users/${userId}`);
  },

  getUserProfileByUsername(username: string): Promise<PublicUserProfile> {
    return request<PublicUserProfile>(`/users/by-username/${encodeURIComponent(username)}`);
  },

  /** 3-25 participants including the caller, so memberIds needs 2-24 other users. */
  createGroup(title: string, memberIds: number[]): Promise<ConversationDetail> {
    return request<ConversationDetail>('/conversations/group', {
      method: 'POST',
      body: JSON.stringify({ title, memberIds }),
    });
  },

  renameConversation(id: number, title: string): Promise<ConversationDetail> {
    return request<ConversationDetail>(`/conversations/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ title }),
    });
  },

  presence(userIds: number[]): Promise<PresenceEvent[]> {
    if (userIds.length === 0) return Promise.resolve([]);
    return request<PresenceEvent[]>(`/users/presence?ids=${userIds.join(',')}`);
  },
};
