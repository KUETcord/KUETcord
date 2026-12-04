import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDemoCollabStore, TEAM_CHAT_PREVIEW_MESSAGE } from '../lib/collab/demoCollabSource';
import { renderApp } from '../test/renderApp';

const CONTEST = 'ICPC Asia Dhaka Regional 2026';

/**
 * Week 6 Day 3: the presentation's Journey B, clicked through the real routes in preview mode, exactly as
 * the viva script runs it: contest discovery -> bookmark -> create playground -> add task -> assign teammate.
 */
describe('Journey B rehearsal (Contest -> Playground -> Kanban)', () => {
  beforeEach(() => resetDemoCollabStore());

  it('walks from a contest to an assigned card on the new team board', async () => {
    renderApp('/opportunities');

    // 1. Discovery and bookmark.
    const bookmark = await screen.findByRole('button', { name: `Bookmark ${CONTEST}` });
    fireEvent.click(bookmark);
    expect(await screen.findByRole('button', { name: `Remove bookmark for ${CONTEST}` })).toHaveAttribute('aria-pressed', 'true');

    // 2. Open the contest and form a team.
    fireEvent.click(screen.getByRole('heading', { name: CONTEST }));
    fireEvent.click(await screen.findByRole('button', { name: /Start Project Playground/i }));
    expect(await screen.findByRole('heading', { name: `${CONTEST} Team` })).toBeInTheDocument();
    expect(screen.getByText('LEAD')).toBeInTheDocument();

    // 3. Invite a teammate from the directory.
    fireEvent.click(screen.getByRole('button', { name: /Invite teammate/ }));
    fireEvent.change(screen.getByLabelText('Search students to invite'), { target: { value: 'Sadia' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Invite Sadia Afrin' }));
    await waitFor(() => expect(screen.getByText('2 members')).toBeInTheDocument());

    // 4. Add a task and assign it to the new teammate.
    fireEvent.change(screen.getByLabelText('New task title'), { target: { value: 'Implement WebSockets' } });
    fireEvent.change(screen.getByLabelText('Assignee'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: /Add task/ }));

    const backlog = screen.getByRole('region', { name: 'Backlog column' });
    expect(await within(backlog).findByText('Implement WebSockets')).toBeInTheDocument();
    expect(within(backlog).getByLabelText('Sadia Afrin')).toBeInTheDocument();

    // Team chat needs the live message engine; in preview the button says so instead of failing.
    expect(screen.getByRole('button', { name: /Team chat/ })).toHaveAttribute('title', TEAM_CHAT_PREVIEW_MESSAGE);
  });

  it('only the LEAD sees "Invite teammate"; already-joined people are not offered again', async () => {
    renderApp('/playgrounds/1');
    await screen.findByRole('heading', { name: 'Team KUETcord: Campus Workflow System' });
    fireEvent.click(screen.getByRole('button', { name: /Invite teammate/ }));

    fireEvent.change(screen.getByLabelText('Search students to invite'), { target: { value: 'a' } });
    expect(screen.queryByRole('list', { name: 'Students to invite' })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Search students to invite'), { target: { value: 'an' } });
    const list = await screen.findByRole('list', { name: 'Students to invite' });
    // Nusrat is the only demo student not already in playground 1.
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual([expect.stringContaining('Nusrat Jahan')]);

    fireEvent.click(screen.getByRole('button', { name: 'Student' }));
    await screen.findByText('CONTRIBUTOR');
    expect(screen.queryByRole('button', { name: /Invite teammate/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Team chat/ })).toBeInTheDocument();
  });
});
