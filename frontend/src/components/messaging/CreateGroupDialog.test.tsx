import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../lib/api';
import { searchDemoDirectory } from '../../fixtures/messagingFixtures';
import { CreateGroupDialog } from './CreateGroupDialog';

function setup(createGroup = vi.fn().mockResolvedValue({ id: 77 })) {
  const onCreated = vi.fn();
  const onOpenChange = vi.fn();
  const searchUsers = vi.fn(searchDemoDirectory);
  render(
    <CreateGroupDialog
      open
      onOpenChange={onOpenChange}
      searchUsers={searchUsers}
      createGroup={createGroup}
      onCreated={onCreated}
    />,
  );
  return { createGroup, onCreated, onOpenChange, searchUsers };
}

async function search(text: string) {
  fireEvent.change(screen.getByLabelText('Search people'), { target: { value: text } });
  await act(async () => {
    vi.advanceTimersByTime(300);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('CreateGroupDialog', () => {
  it('explains what is missing until the group is valid (name + at least 2 others)', async () => {
    const { createGroup } = setup();
    const submit = () => screen.getByRole('button', { name: /Give the group a name|Pick|Create group/ });

    expect(submit()).toHaveTextContent('Give the group a name');
    expect(submit()).toBeDisabled();

    fireEvent.change(screen.getByPlaceholderText(/CSE 3220 Lab Team/), { target: { value: 'Viva squad' } });
    expect(submit()).toHaveTextContent('Pick 2 more people');

    await search('sad');
    fireEvent.click(screen.getByRole('checkbox', { name: /Sadia Islam/ }));
    expect(submit()).toHaveTextContent('Pick 1 more person');

    await search('ra');
    fireEvent.click(screen.getByRole('checkbox', { name: /Rahim Ahmed/ }));
    expect(submit()).toHaveTextContent('Create group');
    expect(screen.getByText('3 people including you')).toHaveClass('truncate');
    expect(createGroup).not.toHaveBeenCalled();
  });

  it('debounces search: one request per pause, nothing for 1 character', async () => {
    const { searchUsers } = setup();
    fireEvent.change(screen.getByLabelText('Search people'), { target: { value: 's' } });
    fireEvent.change(screen.getByLabelText('Search people'), { target: { value: 'sa' } });
    fireEvent.change(screen.getByLabelText('Search people'), { target: { value: 'sad' } });
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    expect(searchUsers).toHaveBeenCalledTimes(1);
    expect(searchUsers).toHaveBeenCalledWith('sad');

    await search('zzz');
    expect(screen.getByText(/No verified students match/)).toBeInTheDocument();
  });

  it('submits the trimmed name and selected ids; chips can be removed', async () => {
    const { createGroup, onCreated, onOpenChange } = setup();
    fireEvent.change(screen.getByPlaceholderText(/CSE 3220 Lab Team/), { target: { value: '  Viva squad  ' } });
    await search('al');
    fireEvent.click(screen.getByRole('checkbox', { name: /Aleksandra/ }));
    await search('jo');
    fireEvent.click(screen.getByRole('checkbox', { name: /^JO Jo/ }));
    await search('ta');
    fireEvent.click(screen.getByRole('checkbox', { name: /Tanvir/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove Tanvir Hasan' }));
    await search('nu');
    fireEvent.click(screen.getByRole('checkbox', { name: /Nusrat/ }));

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Create group' }));
    });

    expect(createGroup).toHaveBeenCalledWith('Viva squad', [104, 105, 107]);
    expect(onCreated).toHaveBeenCalledWith(77, 'Viva squad');
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('shows the server message inline when creation fails, and keeps the form', async () => {
    const createGroup = vi.fn().mockRejectedValue(new ApiError(400, 'A group DM needs between 3 and 25 participants'));
    const { onOpenChange } = setup(createGroup);
    fireEvent.change(screen.getByPlaceholderText(/CSE 3220 Lab Team/), { target: { value: 'Team' } });
    await search('sad');
    fireEvent.click(screen.getByRole('checkbox', { name: /Sadia/ }));
    await search('ra');
    fireEvent.click(screen.getByRole('checkbox', { name: /Rahim/ }));

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Create group' }));
    });

    expect(screen.getByRole('alert')).toHaveTextContent('between 3 and 25 participants');
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });
});
