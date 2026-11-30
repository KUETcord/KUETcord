import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { resetDemoCourseworkStore } from '../lib/coursework/demoCourseworkSource';
import { renderApp } from '../test/renderApp';

const REPORT = 'Design Patterns case study report';
const FIR = 'FIR filter frequency-response lab report';
const GRAPHS = 'Graph algorithms problem set';
const TALK = 'Architecture pattern talk: Web-Queue-Worker in real chat systems';
const DEMO_DAY = 'Algorithm visualizer demo day';

const card = (title: string) => screen.getByRole('article', { name: title });

beforeAll(() => {
  // jsdom lacks ResizeObserver, which Radix Dialog's focus/scroll handling may touch.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

describe('Assignment Hub & Presentation Hub (Phase 7, demo as CR Karim, CSE 3-2)', () => {
  beforeEach(() => resetDemoCourseworkStore());

  it('Assignment Hub: My Batch on by default, cross-department EEE work included, safe link pills; All Terms adds 2-1', async () => {
    renderApp('/assignments');
    expect(await screen.findByRole('article', { name: REPORT })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Assignment Hub' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'My Batch (3-2 · CSE)' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('2 assignments for 3-2 · CSE')).toHaveClass('tabular-nums');

    expect(within(card(FIR)).getByText('Cross-Dept')).toBeInTheDocument();
    expect(within(card(REPORT)).queryByText('Cross-Dept')).not.toBeInTheDocument();
    expect(screen.queryByRole('article', { name: TALK })).not.toBeInTheDocument(); // hubs never mix
    expect(screen.queryByRole('article', { name: GRAPHS })).not.toBeInTheDocument();

    const submit = within(card(REPORT)).getByRole('link', { name: /Submit Work/ });
    expect(submit).toHaveAttribute('href', 'https://classroom.google.com/c/kuet-cse3201');
    expect(submit).toHaveAttribute('target', '_blank');
    expect(submit).toHaveAttribute('rel', 'noopener noreferrer');
    expect(within(card(REPORT)).getByRole('link', { name: /Submitted List/ })).toHaveAttribute('rel', 'noopener noreferrer');
    expect(within(card(FIR)).queryByRole('link')).not.toBeInTheDocument(); // no links posted yet

    fireEvent.click(screen.getByRole('button', { name: 'All Terms' }));
    expect(await screen.findByRole('article', { name: GRAPHS })).toBeInTheDocument();
  });

  it('Presentation Hub shows rooms and "Submit Slides"; ?focus opens one item with its history', async () => {
    renderApp('/presentations?focus=5');
    const demo = await screen.findByRole('article', { name: DEMO_DAY });
    expect(screen.getByRole('heading', { name: 'Presentation Hub' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'All Terms' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(card(TALK)).getByText('Room 304')).toBeInTheDocument();
    expect(within(card(TALK)).getByRole('link', { name: /Submit Slides/ })).toHaveAttribute('target', '_blank');
    expect(screen.queryByRole('article', { name: REPORT })).not.toBeInTheDocument();

    expect(within(demo).getByRole('button', { name: /Hide details/ })).toHaveAttribute('aria-expanded', 'true');
    await waitFor(() => expect(within(demo).getByText('Gallery booked for the club fair')).toBeInTheDocument());
  });

  it('Edit Links modal: unsafe schemes are blocked before the round trip; a valid link becomes a pill', async () => {
    renderApp('/assignments');
    const fir = await screen.findByRole('article', { name: FIR });
    fireEvent.click(within(fir).getByRole('button', { name: /Details/ }));
    fireEvent.click(within(fir).getByRole('button', { name: /Edit Links/ }));

    const dialog = await screen.findByRole('dialog', { name: 'Edit links' });
    const save = within(dialog).getByRole('button', { name: 'Save links' });
    expect(save).toBeDisabled(); // nothing changed yet
    fireEvent.change(within(dialog).getByLabelText('Submission link'), { target: { value: 'javascript:alert(1)' } });
    expect(within(dialog).getByRole('alert')).toHaveTextContent('http:// or https://');
    expect(save).toBeDisabled();

    fireEvent.change(within(dialog).getByLabelText('Submission link'), { target: { value: 'https://forms.gle/eee3110-report' } });
    fireEvent.click(save);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(within(card(FIR)).getByRole('link', { name: /Submit Work/ }))
      .toHaveAttribute('href', 'https://forms.gle/eee3110-report'));
  });

  it('a CR proposes a cross-department presentation for their own batch; the department is locked', async () => {
    renderApp('/presentations');
    await screen.findByRole('article', { name: TALK });
    fireEvent.click(screen.getByRole('button', { name: /Propose presentation/ }));

    const form = screen.getByRole('form', { name: 'Propose a presentation' });
    expect(within(form).getByLabelText('Target department')).toBeDisabled();
    await waitFor(() => expect(within(form).getAllByRole('option').length).toBeGreaterThan(10));
    fireEvent.change(within(form).getByLabelText('Course'), { target: { value: '103' } });
    expect(within(form).getByText(/Cross-Dept: EEE course for CSE students/)).toBeInTheDocument();
    fireEvent.change(within(form).getByLabelText('Approving teacher'), { target: { value: '12' } });
    fireEvent.change(within(form).getByLabelText('presentation title'), { target: { value: 'Audio equalizer walkthrough' } });
    fireEvent.change(within(form).getByLabelText('Room'), { target: { value: 'EEE Lab 1' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Propose presentation' }));

    const created = await screen.findByRole('article', { name: 'Audio equalizer walkthrough' });
    expect(within(created).getByText('Unverified')).toBeInTheDocument();
    expect(within(created).getByText('Cross-Dept')).toBeInTheDocument();
    expect(within(created).getByText('EEE Lab 1')).toBeInTheDocument();
  });

  it('the assigned teacher approves; a student only reads', async () => {
    renderApp('/presentations');
    await screen.findByRole('article', { name: TALK });
    fireEvent.click(screen.getByRole('button', { name: 'Teacher' }));
    const demo = await screen.findByRole('article', { name: DEMO_DAY });

    fireEvent.click(within(demo).getByRole('button', { name: /Details/ }));
    fireEvent.click(within(demo).getByRole('button', { name: /Approve/ }));
    await waitFor(() => expect(within(card(DEMO_DAY)).getByText('Verified')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Student' }));
    const readOnly = await screen.findByRole('article', { name: TALK });
    expect(screen.queryByRole('button', { name: /Propose presentation/ })).not.toBeInTheDocument();
    fireEvent.click(within(readOnly).getByRole('button', { name: /Details/ }));
    expect(within(readOnly).queryByRole('group', { name: 'presentation actions' })).not.toBeInTheDocument();
  });
});
