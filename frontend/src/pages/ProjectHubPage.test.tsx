import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDemoProjectStore } from '../lib/projecthub/demoProjectHubSource';
import { renderApp } from '../test/renderApp';

const DESIGN = 'Campus Workflow System (Design Patterns showcase)';
const FIR = 'FIR filter design on a microcontroller';
const VISUALIZER = 'Shortest-path visualizer';
const DS = 'Data structures mini project';

function card(title: string) {
  return screen.getByRole('article', { name: title });
}

describe('Project Hub (/course-projects, Phase 7)', () => {
  beforeEach(() => resetDemoProjectStore());

  it('"My Batch" is on by default: only the CR\'s batch, cross-department included, with links and the Kanban board', async () => {
    renderApp('/course-projects');
    expect(await screen.findByRole('article', { name: DESIGN })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'My Batch (3-2 · CSE)' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('3 projects for 3-2 · CSE')).toBeInTheDocument();
    expect(screen.queryByRole('article', { name: DS })).not.toBeInTheDocument();

    expect(within(card(FIR)).getByText('Cross-Dept')).toBeInTheDocument();
    expect(within(card(DESIGN)).queryByText('Cross-Dept')).not.toBeInTheDocument();

    const submit = within(card(DESIGN)).getByRole('link', { name: /Submit Project/ });
    expect(submit).toHaveAttribute('href', 'https://forms.gle/kuet-cse3201-project');
    expect(submit).toHaveAttribute('rel', 'noopener noreferrer');
    expect(within(card(DESIGN)).getByRole('link', { name: /Submitted List/ })).toHaveAttribute('target', '_blank');
    expect(within(card(DESIGN)).getByRole('link', { name: /Open Kanban Playground/ })).toHaveAttribute('href', '/playgrounds/1');

    fireEvent.click(screen.getByRole('button', { name: 'All Terms' }));
    expect(await screen.findByRole('article', { name: DS })).toBeInTheDocument();
  });

  it('a CR proposes a cross-department project for their batch; it appears as Unverified', async () => {
    renderApp('/course-projects');
    await screen.findByRole('article', { name: DESIGN });
    fireEvent.click(screen.getByRole('button', { name: /Propose project/ }));

    const form = screen.getByRole('form', { name: 'Propose a project' });
    expect(within(form).getByLabelText('Target department')).toBeDisabled();
    await waitFor(() => expect(within(form).getAllByRole('option').length).toBeGreaterThan(10));
    fireEvent.change(within(form).getByLabelText('Course'), { target: { value: '103' } });
    expect(within(form).getByText(/Cross-Dept: EEE course for CSE students/)).toBeInTheDocument();
    fireEvent.change(within(form).getByLabelText('Approving teacher'), { target: { value: '12' } });
    fireEvent.change(within(form).getByLabelText('Project title'), { target: { value: 'Audio equalizer' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Propose project' }));

    const created = await screen.findByRole('article', { name: 'Audio equalizer' });
    expect(within(created).getByText('Unverified')).toBeInTheDocument();
    expect(within(created).getByText('Cross-Dept')).toBeInTheDocument();
    expect(within(created).getByText('CSE 3-2')).toBeInTheDocument();
  });

  it('the assigned teacher approves; history records it', async () => {
    renderApp('/course-projects');
    await screen.findByRole('article', { name: DESIGN });
    fireEvent.click(screen.getByRole('button', { name: 'Teacher' }));
    const visualizer = await screen.findByRole('article', { name: VISUALIZER });

    fireEvent.click(within(visualizer).getByRole('button', { name: /Details/ }));
    fireEvent.click(within(visualizer).getByRole('button', { name: /Approve/ }));
    // Cards are keyed by version, so re-query after each change instead of holding on to the old node.
    await waitFor(() => expect(within(card(VISUALIZER)).getByText('Verified')).toBeInTheDocument());
    await waitFor(() => expect(within(within(card(VISUALIZER)).getByRole('list')).getAllByRole('listitem')[0])
      .toHaveTextContent('Approved by Prof. Dr. Hasan Mahmud'));

    // Not the approver of the EEE project: no Approve button there.
    fireEvent.click(within(card(FIR)).getByRole('button', { name: /Details/ }));
    expect(within(card(FIR)).queryByRole('button', { name: /Approve/ })).not.toBeInTheDocument();
  });

  it('a CR reschedules with a reason and posts links; a student only reads', async () => {
    renderApp('/course-projects');
    const fir = await screen.findByRole('article', { name: FIR });
    fireEvent.click(within(fir).getByRole('button', { name: /Details/ }));
    fireEvent.click(within(fir).getByRole('button', { name: /Edit links/ }));
    fireEvent.change(within(fir).getByLabelText('Submission link'), { target: { value: 'https://forms.gle/eee3110' } });
    fireEvent.click(within(fir).getByRole('button', { name: /Save links/ }));
    await waitFor(() => expect(within(card(FIR)).getByRole('link', { name: /Submit Project/ }))
      .toHaveAttribute('href', 'https://forms.gle/eee3110'));

    const again = screen.getByRole('article', { name: FIR });
    fireEvent.click(within(again).getByRole('button', { name: /Reschedule/ }));
    fireEvent.change(within(again).getByLabelText('Reason'), { target: { value: 'Lab booked for term finals' } });
    fireEvent.click(within(again).getByRole('button', { name: /Save new date/ }));
    await waitFor(() => expect(within(card(FIR)).getByText('Lab booked for term finals')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Student' }));
    const readOnly = await screen.findByRole('article', { name: VISUALIZER });
    expect(screen.queryByRole('button', { name: /Propose project/ })).not.toBeInTheDocument();
    fireEvent.click(within(readOnly).getByRole('button', { name: /Details/ }));
    expect(within(readOnly).queryByRole('group', { name: 'Project actions' })).not.toBeInTheDocument();
  });
});
