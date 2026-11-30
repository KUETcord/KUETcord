import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '../context/AuthContext';
import { RealtimeProvider } from '../context/RealtimeContext';
import { MessageComposer } from '../components/messaging/MessageComposer';
import { ChatMessageItem } from '../components/messaging/ChatMessageItem';
import { UserProfilePage } from './UserProfilePage';
import type { ChatMessage } from '../lib/chat/messageStore';
import type { UserSearchResult } from '../types/notifications';

const MOCK_USERS: UserSearchResult[] = [
  { id: 102, displayName: 'Sadia Islam', username: 'sadia', department: 'CSE', batch: '2k21', avatarUrl: null },
  { id: 103, displayName: 'Rahim Ahmed', username: 'rahim_2k21', department: 'CSE', batch: '2k21', avatarUrl: null },
];

describe('Chat @mentions and User Profiles', () => {
  it('opens @mention autocomplete in MessageComposer and inserts @username without sending on Enter', async () => {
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

  it('highlights @mentions with own-mention styling and links sender and mentions to profile routes', () => {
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
});
