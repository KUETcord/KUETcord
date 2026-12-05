import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import { LogIn, MessageSquarePlus, Users } from 'lucide-react';
import { ChatPanel } from '../components/messaging/ChatPanel';
import { ConversationList } from '../components/messaging/ConversationList';
import { CreateGroupDialog } from '../components/messaging/CreateGroupDialog';
import { NewDirectDialog } from '../components/messaging/NewDirectDialog';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../context/RealtimeContext';
import { buildChatFixture, parseChatFixtureMode, searchDemoDirectory } from '../fixtures/messagingFixtures';
import { isDemoModeEnabled } from '../lib/demoMode';
import { NOTIFICATION_QUEUE } from '../hooks/useNotifications';
import { usePresence } from '../hooks/usePresence';
import { cn, pluralize } from '../lib/format';
import { messagingApi } from '../lib/messagingApi';
import { notificationsApi } from '../lib/notificationsApi';
import { defaultModeFor, effectiveMode, muteUntilFor, type ModeChoice } from '../lib/notifications/preferences';
import type { NotificationItem, NotificationPreference, UserSearchResult } from '../types/notifications';
import type { ConversationSummary } from '../types/messaging';

/**
 * Core Messaging (Member B). Live mode uses REST + STOMP; demo mode (no token) runs entirely on
 * fixtures selected with ?data=demo|worst|empty|one|huge so the UI can be reviewed without a backend.
 * `?c=<conversationId>` opens a conversation directly (used by notification links).
 */
export function MessagingPage() {
  const { user } = useAuth();
  const { client, status } = useRealtime();
  const location = useLocation();
  const fixtureMode = parseChatFixtureMode(location.search);
  const live = client != null;

  const fixture = useMemo(
    () => (user && !live && isDemoModeEnabled() ? buildChatFixture(fixtureMode, { id: user.id, displayName: user.displayName, username: user.username }) : null),
    [fixtureMode, live, user],
  );

  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [preferences, setPreferences] = useState<Record<number, NotificationPreference>>({});
  const [groupDialogOpen, setGroupDialogOpen] = useState(false);
  const [directDialogOpen, setDirectDialogOpen] = useState(false);
  const requestedId = Number(new URLSearchParams(location.search).get('c')) || null;
  const nextDemoId = useRef(10_000);

  const refresh = useCallback(() => {
    if (!live) return;
    messagingApi
      .listConversations()
      .then(setConversations)
      .catch(() => toast.error('Failed to load conversations'));
    notificationsApi
      .myPreferences()
      .then((list) => setPreferences(Object.fromEntries(list.map((p) => [p.conversationId, p]))))
      .catch(() => undefined);
  }, [live]);

  useEffect(() => {
    if (fixture) {
      setConversations(fixture.conversations);
      setPreferences({});
      setSelectedId(fixture.conversations[0]?.id ?? null);
      return undefined;
    }
    refresh();
    if (!client) return undefined;
    const offReconnect = client.onReconnect(refresh);
    const offNotification = client.subscribe<NotificationItem>(NOTIFICATION_QUEUE, (item) => {
      if (item?.targetType === 'CONVERSATION') {
        refresh();
      }
    });
    return () => {
      offReconnect();
      offNotification();
    };
  }, [client, fixture, refresh]);

  // Deep link from a notification: open that conversation once it is in the list.
  // Applied once per link, so later list updates (unread marks, refreshes) never yank the user back.
  const appliedDeepLink = useRef<number | null>(null);
  useEffect(() => {
    if (requestedId == null || appliedDeepLink.current === requestedId) return;
    if (conversations.some((c) => c.id === requestedId)) {
      appliedDeepLink.current = requestedId;
      setSelectedId(requestedId);
    }
  }, [conversations, requestedId]);

  useEffect(() => {
    if (selectedId == null && conversations.length > 0 && window.matchMedia?.('(min-width: 768px)').matches !== false) {
      setSelectedId(conversations[0].id);
    }
  }, [conversations, selectedId]);

  const peerIds = useMemo(
    () => conversations.map((c) => c.peerUserId).filter((id): id is number => id != null),
    [conversations],
  );
  const presence = usePresence(client, peerIds);

  const markLocallyRead = useCallback((conversationId: number) => {
    setConversations((current) =>
      current.map((c) => (c.id === conversationId && c.unreadCount > 0 ? { ...c, unreadCount: 0 } : c)),
    );
  }, []);

  const mutedIds = useMemo(
    () => new Set(conversations.filter((c) => effectiveMode(preferences[c.id], c.type) === 'MUTED').map((c) => c.id)),
    [conversations, preferences],
  );

  /** Optimistic Notify/Mute change with rollback; the server answer replaces the guess. */
  const chooseMode = useCallback(
    (conversation: ConversationSummary, choice: ModeChoice) => {
      const previous = preferences[conversation.id];
      const muteUntil = muteUntilFor(choice);
      const put = (value: NotificationPreference | undefined) =>
        setPreferences((current) => {
          const next = { ...current };
          if (value) next[conversation.id] = value;
          else delete next[conversation.id];
          return next;
        });
      put({
        conversationId: conversation.id,
        mode: choice.mode,
        muteUntil,
        effectiveMode: choice.mode,
        defaultMode: defaultModeFor(conversation.type),
        explicit: true,
      });
      if (!live) {
        toast.success(choice.label);
        return;
      }
      notificationsApi
        .setPreference(conversation.id, choice.mode, muteUntil)
        .then((saved) => {
          put(saved);
          toast.success(choice.label);
        })
        .catch(() => {
          put(previous);
          toast.error('Could not update notification settings');
        });
    },
    [live, preferences],
  );

  const searchUsers = useCallback((q: string) => (live ? messagingApi.searchUsers(q) : searchDemoDirectory(q)), [live]);

  const searchUsersForMentions = useCallback(
    (q: string) => {
      const trimmed = q.trim();
      if (live) {
        return trimmed.length >= 2 ? messagingApi.searchUsers(trimmed, 8) : Promise.resolve([]);
      }
      return searchDemoDirectory(trimmed);
    },
    [live],
  );

  const createGroup = useCallback(
    async (title: string, memberIds: number[]) => {
      if (live) return messagingApi.createGroup(title, memberIds);
      const id = nextDemoId.current++;
      setConversations((current) => [
        {
          id,
          type: 'GROUP_DM',
          title,
          displayTitle: title,
          peerUserId: null,
          memberCount: memberIds.length + 1,
          unreadCount: 0,
          updatedAt: new Date().toISOString(),
        },
        ...current,
      ]);
      return { id };
    },
    [live],
  );

  const onGroupCreated = useCallback(
    (id: number, title: string) => {
      toast.success(`Group “${title}” created`);
      refresh();
      setSelectedId(id);
    },
    [refresh],
  );

  const openDirect = useCallback(
    async (target: UserSearchResult) => {
      if (live) {
        const detail = await messagingApi.openDirect(target.id);
        setConversations((current) => {
          if (current.some((c) => c.id === detail.id)) return current;
          return [
            {
              id: detail.id,
              type: detail.type,
              title: detail.title,
              displayTitle: detail.displayTitle ?? target.displayName,
              peerUserId: target.id,
              peerAvatarUrl: target.avatarUrl ?? null,
              memberCount: detail.members?.length ?? 2,
              unreadCount: 0,
              updatedAt: detail.updatedAt ?? new Date().toISOString(),
            },
            ...current,
          ];
        });
        return { id: detail.id };
      }
      const existing = conversations.find((c) => c.type === 'DIRECT' && c.peerUserId === target.id);
      if (existing) return { id: existing.id };
      const id = nextDemoId.current++;
      setConversations((current) => [
        {
          id,
          type: 'DIRECT',
          title: null,
          displayTitle: target.displayName,
          peerUserId: target.id,
          peerAvatarUrl: target.avatarUrl ?? null,
          memberCount: 2,
          unreadCount: 0,
          updatedAt: new Date().toISOString(),
        },
        ...current,
      ]);
      return { id };
    },
    [conversations, live],
  );

  const onDirectOpened = useCallback(
    (id: number, target: UserSearchResult) => {
      toast.success(`Opened chat with ${target.displayName}`);
      refresh();
      setSelectedId(id);
    },
    [refresh],
  );

  const renameConversation = useCallback(
    async (conversationId: number, title: string) => {
      if (live) await messagingApi.renameConversation(conversationId, title);
      setConversations((current) =>
        current.map((c) => (c.id === conversationId ? { ...c, title, displayTitle: title } : c)),
      );
      toast.success('Group renamed');
    },
    [live],
  );

  if (!user) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/50 p-8 text-center">
        <h1 className="text-2xl font-bold tracking-[-0.02em] text-white">Core Messaging</h1>
        <p className="text-sm text-slate-400">Sign in with your KUET email to chat with classmates.</p>
        <Link
          to="/auth"
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500"
        >
          <LogIn className="h-4 w-4 shrink-0" />
          Sign in
        </Link>
      </div>
    );
  }

  const selected = conversations.find((c) => c.id === selectedId) ?? null;
  const totalUnread = conversations.reduce((sum, c) => sum + c.unreadCount, 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-[-0.02em] text-white">Core Messaging</h1>
          <p className="text-sm text-slate-400 tabular-nums">
            {pluralize(conversations.length, 'conversation', 'conversations')}
            {totalUnread > 0 && ` · ${pluralize(totalUnread, 'unread message', 'unread messages')}`}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setDirectDialogOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-2 text-sm font-medium text-slate-100 transition-[colors,transform] duration-100 ease-out hover:bg-slate-800 hover:text-white active:scale-[0.97] shrink-0"
          >
            <MessageSquarePlus className="h-4 w-4 shrink-0" aria-hidden="true" />
            New DM
          </button>
          <button
            type="button"
            onClick={() => setGroupDialogOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-medium text-white transition-[colors,transform] duration-100 ease-out hover:bg-emerald-500 active:scale-[0.97] shrink-0"
          >
            <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
            New group
          </button>
        </div>
      </div>

      <NewDirectDialog
        open={directDialogOpen}
        onOpenChange={setDirectDialogOpen}
        currentUserId={user.id}
        searchUsers={searchUsers}
        openDirect={openDirect}
        onOpened={onDirectOpened}
      />

      <CreateGroupDialog
        open={groupDialogOpen}
        onOpenChange={setGroupDialogOpen}
        searchUsers={searchUsers}
        createGroup={createGroup}
        onCreated={onGroupCreated}
      />

      <div className="grid h-[calc(100vh-14rem)] min-h-[30rem] overflow-hidden rounded-xl border border-slate-800 bg-slate-900/40 md:grid-cols-[18rem_minmax(0,1fr)]">
        <aside
          className={cn('min-h-0 overflow-y-auto border-slate-800 md:border-r', selected ? 'hidden md:block' : 'block')}
        >
          <ConversationList
            conversations={conversations}
            selectedId={selectedId}
            presence={presence}
            onSelect={setSelectedId}
            mutedIds={mutedIds}
          />
        </aside>

        <div className={cn('min-h-0 min-w-0', selected ? 'block' : 'hidden md:block')}>
          {selected ? (
            <ChatPanel
              key={selected.id}
              conversation={selected}
              client={client}
              status={live ? status : 'DEMO'}
              me={{ id: user.id, displayName: user.displayName, username: user.username, avatarUrl: user.avatarUrl }}
              demoMembers={fixture?.members[selected.id]}
              demoMessages={fixture?.messages[selected.id]}
              peerStatus={selected.peerUserId != null ? presence[selected.peerUserId] : undefined}
              onRead={markLocallyRead}
              onBack={() => setSelectedId(null)}
              preference={preferences[selected.id]}
              onChooseMode={(choice) => chooseMode(selected, choice)}
              onRename={(title) => renameConversation(selected.id, title)}
              onSearchUsers={selected.type === 'DIRECT' || selected.type === 'GROUP_DM' ? undefined : searchUsersForMentions}
            />
          ) : (
            <div className="flex h-full items-center justify-center p-6 text-sm text-slate-500">
              Select a conversation to start chatting.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
