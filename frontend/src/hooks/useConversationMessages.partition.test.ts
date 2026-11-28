import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RealtimeClient } from '../lib/realtime/RealtimeClient';
import type { ConnectionStatus } from '../lib/realtime/connectionMachine';
import type { ChatMessageDto } from '../types/messaging';
import { useConversationMessages } from './useConversationMessages';

const api = vi.hoisted(() => ({
  history: vi.fn(),
  sync: vi.fn(),
}));
vi.mock('../lib/messagingApi', () => ({ messagingApi: api }));

const ME = { id: 1, displayName: 'Me' };
const CONVERSATION = 12;

function dto(id: number, senderId = 2, overrides: Partial<ChatMessageDto> = {}): ChatMessageDto {
  return {
    id,
    conversationId: CONVERSATION,
    senderId,
    senderName: senderId === ME.id ? 'Me' : 'Sadia Islam',
    content: `message ${id}`,
    idempotencyKey: `server-${id}`,
    createdAt: new Date(1_764_000_000_000 + id * 1000).toISOString(),
    editedAt: null,
    deleted: false,
    ...overrides,
  };
}

/** Minimal stand-in for RealtimeClient: lets the test cut and restore the "network". */
class FakeClient {
  status: ConnectionStatus = 'CONNECTED';
  readonly topics = new Map<string, (body: unknown) => void>();
  readonly reconnectListeners = new Set<() => void>();
  readonly publish = vi.fn((_destination: string, _body: unknown, _receipt?: string) => Promise.resolve());

  subscribe<T>(destination: string, callback: (body: T) => void) {
    this.topics.set(destination, callback as (body: unknown) => void);
    return () => this.topics.delete(destination);
  }

  onReconnect(listener: () => void) {
    this.reconnectListeners.add(listener);
    return () => this.reconnectListeners.delete(listener);
  }

  partition() {
    this.status = 'RECONNECTING';
  }

  heal() {
    this.status = 'CONNECTED';
    this.reconnectListeners.forEach((listener) => listener());
  }

  broadcast(message: ChatMessageDto) {
    this.topics.get(`/topic/conversations/${CONVERSATION}`)?.(message);
  }
}

beforeEach(() => {
  api.history.mockReset();
  api.sync.mockReset();
});

describe('network partition: abrupt disconnect, then reconnect', () => {
  it('recovers every missed message through paged /sync, resends the pending one with the same key, and never duplicates', async () => {
    const client = new FakeClient();
    api.history.mockResolvedValue({ conversationId: CONVERSATION, messages: [dto(1), dto(2)], nextCursor: null, hasMore: false });

    const { result } = renderHook(() =>
      useConversationMessages({ conversationId: CONVERSATION, client: client as unknown as RealtimeClient, me: ME }),
    );
    await waitFor(() => expect(result.current.state.loaded).toBe(true));

    // The Wi-Fi drops: the user keeps typing.
    act(() => client.partition());
    act(() => result.current.send('sent while offline'));
    expect(client.publish).not.toHaveBeenCalled();
    const pending = result.current.state.messages.find((m) => m.content === 'sent while offline');
    expect(pending?.delivery).toBe('SENDING');

    // Three messages were sent by others while we were away; /sync pages them (2 + 1).
    api.sync
      .mockResolvedValueOnce({ conversationId: CONVERSATION, missedMessages: [dto(3), dto(4)], hasMore: true })
      .mockResolvedValueOnce({ conversationId: CONVERSATION, missedMessages: [dto(5)], hasMore: false });

    await act(async () => client.heal());
    await waitFor(() => expect(api.sync).toHaveBeenCalledTimes(2));
    expect(api.sync).toHaveBeenNthCalledWith(1, CONVERSATION, 2);
    expect(api.sync).toHaveBeenNthCalledWith(2, CONVERSATION, 4);

    // The pending message is resent once, with its original idempotency key (the server dedupes).
    expect(client.publish).toHaveBeenCalledTimes(1);
    const [destination, body] = client.publish.mock.calls[0];
    expect(destination).toBe(`/app/conversations/${CONVERSATION}/messages`);
    expect((body as { idempotencyKey: string }).idempotencyKey).toBe(pending?.idempotencyKey);

    // A late live copy of message 5 and the server echo of our own message arrive too.
    act(() => {
      client.broadcast(dto(5));
      client.broadcast(dto(6, ME.id, { content: 'sent while offline', idempotencyKey: pending!.idempotencyKey }));
    });

    const ids = result.current.state.messages.map((m) => m.id);
    expect(ids).toEqual([1, 2, 3, 4, 5, 6]);
    expect(result.current.state.messages.at(-1)?.delivery).toBe('SENT');
  });
});
