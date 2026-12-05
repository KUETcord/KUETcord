import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '../context/AuthContext';
import { RealtimeProvider } from '../context/RealtimeContext';
import { ChatPanel } from '../components/messaging/ChatPanel';
import { MessageComposer } from '../components/messaging/MessageComposer';
import { ChatMessageItem } from '../components/messaging/ChatMessageItem';
import { CtEventCard } from '../components/cthub/CtEventCard';
import { UserProfilePage } from './UserProfilePage';
import type { ChatMessage } from '../lib/chat/messageStore';
import type { CtEventSummary } from '../types/domain';
import type { ConversationMember, ConversationSummary } from '../types/messaging';
import type { UserSearchResult } from '../types/notifications';

const MOCK_USERS: UserSearchResult[] = [
  { id: 102, displayName: 'Sadia Islam', username: 'sadia', department: 'CSE', batch: '2k21', avatarUrl: null },
  { id: 103, displayName: 'Rahim Ahmed', username: 'rahim_2k21', department: 'CSE', batch: '2k21', avatarUrl: null },
  { id: 999, displayName: 'Outsider Student', username: 'outsider', department: 'EEE', batch: '2k21', avatarUrl: null },
];

const ME = { id: 1, displayName: 'Abir Hossain', username: 'abir' };

const GROUP_MEMBERS: ConversationMember[] = [
  { userId: 1, displayName: 'Abir Hossain', username: 'abir', groupRole: 'GROUP_OWNER', joinedAt: '2026-11-20T00:00:00Z' },
  { userId: 102, displayName: 'Sadia Islam', username: 'sadia', groupRole: 'GROUP_ADMIN', joinedAt: '2026-11-20T00:00:00Z' },
  { userId: 103, displayName: 'Rahim Ahmed', username: 'rahim_2k21', groupRole: 'GROUP_MEMBER', joinedAt: '2026-11-20T00:00:00Z' },
];

const DIRECT_MEMBERS: ConversationMember[] = [
  { userId: 1, displayName: 'Abir Hossain', username: 'abir', groupRole: 'GROUP_MEMBER', joinedAt: '2026-11-20T00:00:00Z' },
  { userId: 102, displayName: 'Sadia Islam', username: 'sadia', groupRole: 'GROUP_MEMBER', joinedAt: '2026-11-20T00:00:00Z' },
];

describe('Chat @mentions and User Profiles', () => {
  it('opens @mention autocomplete in MessageComposer (CHANNEL) and inserts @username without sending on Enter', async () => {
    const onSend = vi.fn();
    const onTyping = vi.fn();
    const onSearchUsers = vi.fn(async (q: string) =>
      MOCK_USERS.filter(
        (u) =>
          q.length === 0 ||
          (u.username ?? '').toLowerCase().startsWith(q.toLowerCase()) ||
          u.displayName.toLowerCase().includes(q.toLowerCase()),
      ),
    );

    render(
      <MessageComposer
        placeholder="Message #cse-3201"
        onSend={onSend}
        onTyping={onTyping}
        onSearchUsers={onSearchUsers}
      />,
    );

    const textarea = screen.getByPlaceholderText('Message #cse-3201') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: 'Hey @sa', selectionStart: 7 } });

    const listbox = await screen.findByRole('listbox', { name: /mention suggestions/i });
    expect(listbox).toBeInTheDocument();
    const option = await screen.findByRole('option', { name: /Sadia Islam/i });
    expect(option).toHaveAttribute('aria-selected', 'true');

    // Pressing Enter selects the mention and does NOT send the message
    fireEvent.keyDown(textarea, { key: 'Enter' });

    await waitFor(() => {
      expect(textarea.value).toBe('Hey @sadia ');
    });
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('restricts @mention autocomplete strictly to active members in GROUP_DM and NEVER calls global onSearchUsers', async () => {
    const onSearchUsers = vi.fn(async () => MOCK_USERS);
    const groupConv: ConversationSummary = {
      id: 10,
      type: 'GROUP_DM',
      title: 'CSE 3220 Lab Team',
      displayTitle: 'CSE 3220 Lab Team',
      peerUserId: null,
      memberCount: 3,
      unreadCount: 0,
      updatedAt: '2026-11-24T10:15:00Z',
    };

    render(
      <MemoryRouter>
        <ChatPanel
          conversation={groupConv}
          client={null}
          status="DEMO"
          me={ME}
          demoMembers={GROUP_MEMBERS}
          demoMessages={[]}
          onRead={vi.fn()}
          onBack={vi.fn()}
          onChooseMode={vi.fn()}
          onRename={vi.fn(async () => undefined)}
          onSearchUsers={onSearchUsers}
        />
      </MemoryRouter>,
    );

    const textarea = screen.getByPlaceholderText('Message CSE 3220 Lab Team') as HTMLTextAreaElement;

    // Typing '@' shows ONLY the 2 other active group members (sadia, rahim_2k21), never self or outsider
    fireEvent.change(textarea, { target: { value: '@', selectionStart: 1 } });
    const options = await screen.findAllByRole('option');
    expect(options).toHaveLength(2);
    expect(screen.getByRole('option', { name: /Sadia Islam/i })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /Rahim Ahmed/i })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Outsider Student/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Abir Hossain/i })).not.toBeInTheDocument();

    // Typing an outsider's username shows NO suggestions and never invokes global search
    fireEvent.change(textarea, { target: { value: '@out', selectionStart: 4 } });
    await new Promise((resolve) => setTimeout(resolve, 180));
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(onSearchUsers).not.toHaveBeenCalled();
  });

  it('restricts @mention autocomplete strictly to the DM peer in DIRECT chat and NEVER calls global onSearchUsers', async () => {
    const onSearchUsers = vi.fn(async () => MOCK_USERS);
    const directConv: ConversationSummary = {
      id: 11,
      type: 'DIRECT',
      title: null,
      displayTitle: 'Sadia Islam',
      peerUserId: 102,
      memberCount: 2,
      unreadCount: 0,
      updatedAt: '2026-11-24T10:15:00Z',
    };

    render(
      <MemoryRouter>
        <ChatPanel
          conversation={directConv}
          client={null}
          status="DEMO"
          me={ME}
          demoMembers={DIRECT_MEMBERS}
          demoMessages={[]}
          onRead={vi.fn()}
          onBack={vi.fn()}
          onChooseMode={vi.fn()}
          onRename={vi.fn(async () => undefined)}
          onSearchUsers={onSearchUsers}
        />
      </MemoryRouter>,
    );

    const textarea = screen.getByPlaceholderText('Message Sadia Islam') as HTMLTextAreaElement;

    // Typing '@' in a 1:1 DM suggests ONLY Sadia (never Rahim, Outsider, or self)
    fireEvent.change(textarea, { target: { value: '@', selectionStart: 1 } });
    const options = await screen.findAllByRole('option');
    expect(options).toHaveLength(1);
    expect(screen.getByRole('option', { name: /Sadia Islam/i })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Rahim Ahmed/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Outsider Student/i })).not.toBeInTheDocument();

    // Typing '@rahim' (a non-member of this DM) shows NO suggestions and NEVER calls global search
    fireEvent.change(textarea, { target: { value: '@rahim', selectionStart: 6 } });
    await new Promise((resolve) => setTimeout(resolve, 180));
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(onSearchUsers).not.toHaveBeenCalled();
  });

  it('renders @outsider as plain text in GROUP_DM / DIRECT chats while keeping @member as a clickable mention pill', () => {
    const message: ChatMessage = {
      id: 55,
      clientKey: 'msg-55',
      conversationId: 10,
      senderId: 102,
      senderName: 'Sadia Islam',
      content: 'Hey @outsider and @rahim_2k21, please check @abir too.',
      idempotencyKey: 'k-55',
      createdAt: '2026-11-24T10:15:00Z',
      deleted: false,
      delivery: 'SENT',
    };

    render(
      <MemoryRouter>
        <ChatMessageItem
          message={message}
          isOwn={false}
          grouped={false}
          onRetry={vi.fn()}
          currentUsername="abir"
          allowedMentionUsernames={new Set(['abir', 'sadia', 'rahim_2k21'])}
        />
      </MemoryRouter>,
    );

    // @outsider is NOT a member -> must render as plain text, NOT a link/mention pill
    expect(screen.queryByRole('link', { name: '@outsider' })).not.toBeInTheDocument();
    expect(screen.getByText(/Hey @outsider and/i)).toBeInTheDocument();

    // Actual members (@rahim_2k21 and @abir) render as highlighted clickable mention links
    const memberMention = screen.getByRole('link', { name: '@rahim_2k21' });
    expect(memberMention).toHaveAttribute('href', '/users/u/rahim_2k21');
    expect(memberMention).toHaveAttribute('data-mention', 'rahim_2k21');

    const selfMention = screen.getByRole('link', { name: '@abir' });
    expect(selfMention).toHaveAttribute('href', '/users/u/abir');
    expect(selfMention).toHaveAttribute('data-mention-self', 'true');
  });

  it('highlights @mentions with own-mention styling and links sender and mentions to profile routes in channels', () => {
    const message: ChatMessage = {
      id: 42,
      clientKey: 'msg-42',
      conversationId: 1,
      senderId: 102,
      senderName: 'Sadia Islam',
      content: 'Hey @rahim_2k21 and @tashfiq. Also email me at sadia@stud.kuet.ac.bd',
      idempotencyKey: 'k-42',
      createdAt: '2026-11-24T10:15:00Z',
      deleted: false,
      delivery: 'SENT',
    };

    render(
      <MemoryRouter>
        <ChatMessageItem
          message={message}
          isOwn={false}
          grouped={false}
          onRetry={vi.fn()}
          currentUsername="tashfiq"
        />
      </MemoryRouter>,
    );

    // Sender avatar and display name link to /users/102
    const profileLinks = screen.getAllByRole('link', { name: /View Sadia Islam's profile/i });
    expect(profileLinks).toHaveLength(2);
    for (const link of profileLinks) {
      expect(link).toHaveAttribute('href', '/users/102');
    }

    // Other mention (@rahim_2k21) links to /users/u/rahim_2k21
    const otherMention = screen.getByRole('link', { name: '@rahim_2k21' });
    expect(otherMention).toHaveAttribute('href', '/users/u/rahim_2k21');
    expect(otherMention).toHaveAttribute('data-mention-self', 'false');

    // Own mention (@tashfiq) trims trailing dot and gets emerald self-mention styling
    const selfMention = screen.getByRole('link', { name: '@tashfiq' });
    expect(selfMention).toHaveAttribute('href', '/users/u/tashfiq');
    expect(selfMention).toHaveAttribute('data-mention-self', 'true');
    expect(selfMention.className).toContain('emerald');

    // Emails are not turned into mention links
    expect(screen.queryByRole('link', { name: /@stud\.kuet\.ac\.bd/i })).not.toBeInTheDocument();
  });

  it('renders UserProfilePage details and Message button for another user', async () => {
    render(
      <AuthProvider>
        <RealtimeProvider>
          <MemoryRouter initialEntries={['/users/u/sadia']}>
            <Routes>
              <Route path="/users/u/:username" element={<UserProfilePage />} />
              <Route path="/users/:userId" element={<UserProfilePage />} />
              <Route path="/chat" element={<div>Chat Destination</div>} />
            </Routes>
          </MemoryRouter>
        </RealtimeProvider>
      </AuthProvider>,
    );

    expect(await screen.findByRole('heading', { name: 'Sadia Islam' })).toBeInTheDocument();
    expect(screen.getByText('@sadia')).toBeInTheDocument();
    expect(screen.getByText('CSE')).toBeInTheDocument();
    expect(screen.getByText('2k21')).toBeInTheDocument();

    const messageBtn = screen.getByRole('button', { name: /message/i });
    expect(messageBtn).toBeInTheDocument();
    fireEvent.click(messageBtn);

    expect(await screen.findByText('Chat Destination')).toBeInTheDocument();
  });

  it('renders sender profile image in ChatMessageItem when senderAvatarUrl is set and falls back to initials when null', () => {
    const withAvatar: ChatMessage = {
      id: 71,
      clientKey: 'msg-71',
      conversationId: 1,
      senderId: 102,
      senderName: 'Sadia Islam',
      senderAvatarUrl: 'https://cdn.example.com/avatars/sadia.png',
      content: 'Avatar check!',
      idempotencyKey: 'k-71',
      createdAt: '2026-11-24T10:15:00Z',
      deleted: false,
      delivery: 'SENT',
    };

    const { rerender } = render(
      <MemoryRouter>
        <ChatMessageItem message={withAvatar} isOwn={false} grouped={false} onRetry={vi.fn()} />
      </MemoryRouter>,
    );

    const img = screen.getByRole('img', { name: 'Sadia Islam' });
    expect(img).toHaveAttribute('src', 'https://cdn.example.com/avatars/sadia.png');

    rerender(
      <MemoryRouter>
        <ChatMessageItem
          message={{ ...withAvatar, id: 72, clientKey: 'msg-72', senderAvatarUrl: null }}
          isOwn={false}
          grouped={false}
          onRetry={vi.fn()}
        />
      </MemoryRouter>,
    );

    expect(screen.queryByRole('img', { name: 'Sadia Islam' })).not.toBeInTheDocument();
    expect(screen.getByText('SI')).toBeInTheDocument();
  });

  it('renders proposer profile image in CtEventCard when submittedByAvatarUrl is set and falls back to initials when null', () => {
    const baseEvent: CtEventSummary = {
      id: 301,
      courseOfferingId: 10,
      courseCode: 'CSE 3201',
      courseTitle: 'Software Engineering',
      assessmentType: 'CT',
      title: 'CT 2 — Design Patterns',
      scheduledAt: '2026-12-10T04:00:00Z',
      durationMinutes: 30,
      coveredTopics: 'Observer, Strategy',
      status: 'VERIFIED',
      submittedById: 102,
      submittedByName: 'Sadia Islam',
      submittedByAvatarUrl: 'https://cdn.example.com/avatars/sadia-ct.png',
      assignedTeacherId: 50,
      assignedTeacherName: 'Dr. Rahman',
      verifiedById: 50,
      verifiedByName: 'Dr. Rahman',
      version: 1,
      createdAt: '2026-11-24T10:00:00Z',
      updatedAt: '2026-11-24T10:00:00Z',
    };

    const { rerender } = render(
      <MemoryRouter>
        <CtEventCard
          event={baseEvent}
          currentUserId={1}
          currentUserRole="STUDENT"
          canApprove={false}
          canRescheduleOrCancel={false}
          verifyingId={null}
          onVerify={vi.fn()}
          onOpenReschedule={vi.fn()}
          onOpenCancel={vi.fn()}
        />
      </MemoryRouter>,
    );

    const img = screen.getByRole('img', { name: 'Sadia Islam' });
    expect(img).toHaveAttribute('src', 'https://cdn.example.com/avatars/sadia-ct.png');

    rerender(
      <MemoryRouter>
        <CtEventCard
          event={{ ...baseEvent, submittedByAvatarUrl: null }}
          currentUserId={1}
          currentUserRole="STUDENT"
          canApprove={false}
          canRescheduleOrCancel={false}
          verifyingId={null}
          onVerify={vi.fn()}
          onOpenReschedule={vi.fn()}
          onOpenCancel={vi.fn()}
        />
      </MemoryRouter>,
    );

    expect(screen.queryByRole('img', { name: 'Sadia Islam' })).not.toBeInTheDocument();
    expect(screen.getByText('SI')).toBeInTheDocument();
  });
});
