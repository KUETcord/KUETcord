import { fireEvent, screen, within } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';
import { renderApp } from '../../test/renderApp';

beforeAll(() => {
  // jsdom lacks ResizeObserver, which Radix Popover positioning uses.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

describe('NotificationBell (demo inbox, no backend)', () => {
  it('shows the unread badge, opens the inbox and marks everything read', () => {
    renderApp('/?data=demo');

    const bell = screen.getByRole('button', { name: 'Notifications, 3 unread' });
    expect(screen.getByTestId('notification-badge')).toHaveTextContent('3');
    expect(screen.getByTestId('notification-badge')).toHaveClass('tabular-nums');

    fireEvent.click(bell);
    const list = screen.getByRole('list', { name: 'Notification list' });
    expect(within(list).getByText(/Sadia Islam mentioned you/)).toBeInTheDocument();
    expect(within(list).getAllByLabelText('Unread')).toHaveLength(3);

    fireEvent.click(screen.getByRole('button', { name: /Mark all read/ }));
    expect(screen.queryByTestId('notification-badge')).not.toBeInTheDocument();
    expect(within(list).queryAllByLabelText('Unread')).toHaveLength(0);
    expect(screen.getByText('All caught up')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Mark all read/ })).toBeDisabled();
  });

  it('caps 1,284 unread at 99+ and keeps an 80-char emoji title inside the panel (worst case)', () => {
    renderApp('/?data=worst');

    expect(screen.getByTestId('notification-badge')).toHaveTextContent('99+');
    fireEvent.click(screen.getByRole('button', { name: 'Notifications, 1284 unread' }));

    const title = '🎓📚 CSE 3220 Software Engineering Lab — Final Viva Prep, Demo Rehearsal & Docs 🚀🔥';
    expect(screen.getByTitle(title)).toHaveClass('line-clamp-2', '[overflow-wrap:anywhere]');
    expect(screen.getByTitle('x'.repeat(300))).toHaveClass('truncate');
    expect(screen.getByText('1,284 unread')).toHaveClass('tabular-nums');
  });

  it('clicking an entry marks only that one read and opens its target', () => {
    renderApp('/?data=demo');
    fireEvent.click(screen.getByRole('button', { name: 'Notifications, 3 unread' }));

    fireEvent.click(screen.getByText(/You were assigned/));

    expect(screen.getByRole('button', { name: 'Notifications, 2 unread' })).toBeInTheDocument();
  });

  it('has a helpful empty state', () => {
    renderApp('/?data=empty');
    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));
    expect(screen.getByText('No notifications yet')).toBeInTheDocument();
  });
});
