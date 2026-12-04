import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDemoStudyStore } from '../lib/study/demoStudySource';
import { renderApp } from '../test/renderApp';

const CR_NOTICE = 'CSE 3-2: CT-2 seating plan and syllabus';
const EEE_NOTICE = 'EEE 3-1: Power electronics lab viva schedule';

describe('Campus Pulse feed (Week 5, Day 3)', () => {
  beforeEach(() => resetDemoStudyStore());

  it('lists announcements newest first and filters by Club, Seminar and Department chips', async () => {
    renderApp('/campus-pulse');
    const feed = await screen.findByRole('feed', { name: 'Announcements' });
    const titles = within(feed).getAllByRole('heading').map((h) => h.textContent);
    // The CR preview user (CSE 3-2) starts in "My Batch": their CR notice plus every campus-wide notice.
    expect(titles[0]).toBe(CR_NOTICE);
    expect(titles[1]).toBe('Intra-KUET Programming Contest: registration open');
    expect(titles).toHaveLength(7);

    fireEvent.click(screen.getByRole('button', { name: 'Department' }));
    expect(screen.getByRole('button', { name: 'Department' })).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(within(screen.getByRole('feed')).getAllByRole('article')).toHaveLength(2));
    expect(screen.getByText('CSE 3103 CT-2 moved to Sunday, 10:00')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Seminar' }));
    await waitFor(() => expect(within(screen.getByRole('feed')).getAllByRole('article')).toHaveLength(2));
    expect(screen.getByText('2 announcements')).toBeInTheDocument();
  });

  it('students see no composer; a Teacher publishes and the post appears at the top', async () => {
    renderApp('/campus-pulse');
    await screen.findByRole('feed');
    fireEvent.click(screen.getByRole('button', { name: 'Student' }));
    await screen.findByRole('button', { name: /My Batch/ });
    expect(screen.queryByRole('form', { name: 'Publish an announcement' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Teacher' }));
    const form = await screen.findByRole('form', { name: 'Publish an announcement' });
    fireEvent.change(within(form).getByLabelText('Organization'), { target: { value: 'Department of CSE' } });
    fireEvent.change(within(form).getByLabelText('Announcement title'), { target: { value: 'Lab 3 closed on Friday' } });
    fireEvent.change(within(form).getByLabelText('Announcement body'), { target: { value: 'Maintenance work.' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Publish' }));

    await waitFor(() => expect(within(screen.getByRole('feed')).getAllByRole('heading')[0]).toHaveTextContent('Lab 3 closed on Friday'));
  });
});

describe('Campus Pulse Year-Term targeting and CR notices (Phase 7)', () => {
  beforeEach(() => resetDemoStudyStore());

  it('"My Batch" is on by default and hides other batches; "All Notices" shows them, with audience and role badges', async () => {
    renderApp('/campus-pulse');
    const feed = await screen.findByRole('feed');
    expect(screen.getByRole('button', { name: 'My Batch (3-2 · CSE)' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(feed).queryByText(EEE_NOTICE)).not.toBeInTheDocument();

    const crCard = within(feed).getByRole('article', { name: CR_NOTICE });
    expect(within(crCard).getByText('CR Notice')).toBeInTheDocument();
    expect(within(crCard).getByText('CSE · 3-2')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'All Notices' }));
    const eeeCard = await screen.findByRole('article', { name: EEE_NOTICE });
    expect(within(eeeCard).getByText('Official / Staff')).toBeInTheDocument();
    expect(within(eeeCard).getByText('EEE · 3-1')).toBeInTheDocument();
    expect(within(screen.getByRole('article', { name: 'Intra-KUET Programming Contest: registration open' })).getByText('Everyone')).toBeInTheDocument();
  });

  it('a CR posts a batch notice: department locked to their own, Year-Term preset, CR badge on the result', async () => {
    renderApp('/campus-pulse');
    const form = await screen.findByRole('form', { name: 'Publish an announcement' });
    expect(within(form).getByLabelText('Target department')).toBeDisabled();
    expect(within(form).getByLabelText('Target department')).toHaveValue('CSE');
    expect(within(form).getByLabelText('Target Year-Term')).toHaveValue('3-2');
    expect(within(form).queryByRole('option', { name: 'All Departments' })).not.toBeInTheDocument();

    fireEvent.change(within(form).getByLabelText('Organization'), { target: { value: 'CSE 3-2 CR' } });
    fireEvent.change(within(form).getByLabelText('Announcement title'), { target: { value: 'Extra class on Saturday' } });
    fireEvent.change(within(form).getByLabelText('Announcement body'), { target: { value: 'Room 302 at 10:00.' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Post CR notice' }));

    const card = await screen.findByRole('article', { name: 'Extra class on Saturday' });
    expect(within(card).getByText('CR Notice')).toBeInTheDocument();
    expect(within(card).getByText('CSE · 3-2')).toBeInTheDocument();
  });

  it('staff may target any department, or everyone', async () => {
    renderApp('/campus-pulse');
    await screen.findByRole('feed');
    fireEvent.click(screen.getByRole('button', { name: 'Teacher' }));
    const form = await screen.findByRole('form', { name: 'Publish an announcement' });
    expect(within(form).getByLabelText('Target department')).not.toBeDisabled();
    fireEvent.change(within(form).getByLabelText('Target department'), { target: { value: 'EEE' } });
    fireEvent.change(within(form).getByLabelText('Target Year-Term'), { target: { value: '2-2' } });
    fireEvent.change(within(form).getByLabelText('Organization'), { target: { value: 'Department of EEE' } });
    fireEvent.change(within(form).getByLabelText('Announcement title'), { target: { value: 'EEE 2-2 viva' } });
    fireEvent.change(within(form).getByLabelText('Announcement body'), { target: { value: 'Lab 1.' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Publish' }));

    const card = await screen.findByRole('article', { name: 'EEE 2-2 viva' });
    expect(within(card).getByText('Official / Staff')).toBeInTheDocument();
    expect(within(card).getByText('EEE · 2-2')).toBeInTheDocument();
  });
});
