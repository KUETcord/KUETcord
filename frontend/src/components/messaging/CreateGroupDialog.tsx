import { useEffect, useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Check, Loader2, Search, Users, X } from 'lucide-react';
import { ApiError } from '../../lib/api';
import { cn, pluralize } from '../../lib/format';
import { UserAvatar } from '../common/UserAvatar';
import type { UserSearchResult } from '../../types/notifications';

/** Matches ConversationService: 3-25 participants including the creator. */
export const MIN_OTHER_MEMBERS = 2;
export const MAX_OTHER_MEMBERS = 24;
export const MAX_TITLE_LENGTH = 150;
const SEARCH_DEBOUNCE_MS = 250;

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  searchUsers: (q: string) => Promise<UserSearchResult[]>;
  createGroup: (title: string, memberIds: number[]) => Promise<{ id: number }>;
  onCreated: (conversationId: number, title: string) => void;
}

/**
 * Group DM creation: name, debounced people search, multi-select with removable chips.
 * Validation mirrors the server (name 1-150 chars, 2-24 other people) so the button explains
 * what is missing instead of failing after a round trip.
 */
export function CreateGroupDialog({ open, onOpenChange, searchUsers, createGroup, onCreated }: Props) {
  const [title, setTitle] = useState('');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<UserSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState<UserSearchResult[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setTitle('');
      setQuery('');
      setResults([]);
      setSelected([]);
      setError(null);
    }
  }, [open]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      setSearching(false);
      return undefined;
    }
    setSearching(true);
    let cancelled = false;
    const timer = window.setTimeout(() => {
      searchUsers(q)
        .then((found) => {
          if (!cancelled) setResults(found);
        })
        .catch(() => {
          if (!cancelled) setResults([]);
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, searchUsers]);

  const selectedIds = useMemo(() => new Set(selected.map((u) => u.id)), [selected]);
  const trimmedTitle = title.trim();
  const atCapacity = selected.length >= MAX_OTHER_MEMBERS;

  const problem = !trimmedTitle
    ? 'Give the group a name'
    : trimmedTitle.length > MAX_TITLE_LENGTH
      ? `Name must be at most ${MAX_TITLE_LENGTH} characters`
      : selected.length < MIN_OTHER_MEMBERS
        ? `Pick ${pluralize(MIN_OTHER_MEMBERS - selected.length, 'more person', 'more people')}`
        : null;

  const toggle = (user: UserSearchResult) => {
    setSelected((current) =>
      current.some((u) => u.id === user.id)
        ? current.filter((u) => u.id !== user.id)
        : current.length >= MAX_OTHER_MEMBERS
          ? current
          : [...current, user],
    );
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (problem || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const created = await createGroup(trimmedTitle, selected.map((u) => u.id));
      onCreated(created.id, trimmedTitle);
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create the group. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="kuet-dialog-overlay fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm" />
        <Dialog.Content className="kuet-dialog-content fixed left-1/2 top-1/2 z-50 flex max-h-[90vh] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl focus:outline-none">
          <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
            <div className="flex items-start justify-between gap-4 border-b border-slate-800 p-5">
              <div className="min-w-0">
                <Dialog.Title className="text-lg font-semibold tracking-tight text-white">New group</Dialog.Title>
                <Dialog.Description className="text-sm text-slate-400">
                  3 to 25 people including you. You become the group owner.
                </Dialog.Description>
              </div>
              <Dialog.Close
                aria-label="Close"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white shrink-0"
              >
                <X className="h-4 w-4" />
              </Dialog.Close>
            </div>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
              <label className="block space-y-1.5">
                <span className="flex items-center justify-between text-xs font-medium text-slate-300">
                  <span>Group name</span>
                  <span className={cn('tabular-nums', title.length > MAX_TITLE_LENGTH ? 'text-rose-400' : 'text-slate-500')}>
                    {title.length} / {MAX_TITLE_LENGTH}
                  </span>
                </span>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. CSE 3220 Lab Team"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
                />
              </label>

              {selected.length > 0 && (
                <ul className="flex flex-wrap gap-1.5" aria-label="Selected people">
                  {selected.map((user) => (
                    <li key={user.id}>
                      <button
                        type="button"
                        onClick={() => toggle(user)}
                        aria-label={`Remove ${user.displayName}`}
                        className="inline-flex max-w-[12rem] items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 py-0.5 pl-2.5 pr-1.5 text-xs text-emerald-200 hover:bg-emerald-500/20"
                      >
                        <span className="truncate">{user.displayName}</span>
                        <X className="h-3 w-3 shrink-0" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              <div className="space-y-1.5">
                <label className="relative block">
                  <span className="sr-only">Search people</span>
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search by name, username or roll"
                    aria-label="Search people"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 py-2 pl-9 pr-9 text-sm text-white placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
                  />
                  {searching && (
                    <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500 motion-safe:animate-spin" aria-label="Searching" />
                  )}
                </label>

                {query.trim().length >= 2 && !searching && results.length === 0 && (
                  <p className="px-1 py-3 text-center text-xs text-slate-500">No verified students match “{query.trim()}”.</p>
                )}

                {results.length > 0 && (
                  <ul className="max-h-56 space-y-0.5 overflow-y-auto rounded-lg border border-slate-800 p-1" aria-label="Search results">
                    {results.map((user) => {
                      const isSelected = selectedIds.has(user.id);
                      const blocked = !isSelected && atCapacity;
                      return (
                        <li key={user.id}>
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={isSelected}
                            disabled={blocked}
                            onClick={() => toggle(user)}
                            className={cn(
                              'flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left transition-colors duration-150 ease-out disabled:opacity-40',
                              isSelected ? 'bg-emerald-500/10' : 'hover:bg-slate-800/70',
                            )}
                          >
                            <UserAvatar
                              name={user.displayName}
                              avatarUrl={user.avatarUrl}
                              className="h-8 w-8 bg-slate-800 text-[11px] text-slate-300"
                            />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm text-slate-100" title={user.displayName}>
                                {user.displayName}
                              </span>
                              <span className="block truncate text-[11px] text-slate-500">
                                {[user.username && `@${user.username}`, user.department, user.batch].filter(Boolean).join(' · ')}
                              </span>
                            </span>
                            <span
                              className={cn(
                                'flex h-5 w-5 items-center justify-center rounded border shrink-0',
                                isSelected ? 'border-emerald-500 bg-emerald-500 text-slate-950' : 'border-slate-600',
                              )}
                              aria-hidden="true"
                            >
                              {isSelected && <Check className="h-3.5 w-3.5" />}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {error && (
                <p role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                  {error}
                </p>
              )}
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-slate-800 p-4">
              <p className="flex min-w-0 items-center gap-1.5 text-xs text-slate-400 tabular-nums">
                <Users className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {pluralize(selected.length + 1, 'person', 'people')} including you
                  {atCapacity && ' · group is full'}
                </span>
              </p>
              <button
                type="submit"
                disabled={problem != null || submitting}
                title={problem ?? undefined}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition-colors duration-150 ease-out hover:bg-emerald-500 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500 shrink-0"
              >
                {submitting && <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />}
                {problem ?? 'Create group'}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
