import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../lib/api';
import { TeamChatButton } from './TeamChatButton';

function Where() {
  const location = useLocation();
  return <p data-testid="where">{location.pathname + location.search}</p>;
}

function renderButton(open: () => Promise<never> | Promise<unknown>, demo = false) {
  return render(
    <MemoryRouter initialEntries={['/playgrounds/7']}>
      <Routes>
        <Route path="/playgrounds/7" element={<TeamChatButton open={open as never} demo={demo} />} />
        <Route path="/messaging" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('<TeamChatButton /> (Week 6 Day 1)', () => {
  it('opens the team conversation in Core Messaging via ?c=', async () => {
    const open = vi.fn().mockResolvedValue({ conversationId: 42, type: 'PLAYGROUND', title: 'Team', memberCount: 3, created: true });
    renderButton(open);
    fireEvent.click(screen.getByRole('button', { name: /Team chat/ }));
    expect(await screen.findByTestId('where')).toHaveTextContent('/messaging?c=42');
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('stays put when the server refuses (e.g. 403 for a non-member)', async () => {
    const open = vi.fn().mockRejectedValue(new ApiError(403, 'Only members of this playground can use its team chat'));
    renderButton(open);
    fireEvent.click(screen.getByRole('button', { name: /Team chat/ }));
    await vi.waitFor(() => expect(screen.getByRole('button', { name: /Team chat/ })).not.toBeDisabled());
    expect(screen.queryByTestId('where')).not.toBeInTheDocument();
  });

  it('in preview mode never calls the engine', () => {
    const open = vi.fn();
    renderButton(open, true);
    fireEvent.click(screen.getByRole('button', { name: /Team chat/ }));
    expect(open).not.toHaveBeenCalled();
  });
});
