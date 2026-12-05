import { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Loader2, MessageSquarePlus, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import { ApiError } from '../../lib/api';
import { cn } from '../../lib/format';
import { UserAvatar } from '../common/UserAvatar';
import type { UserSearchResult } from '../../types/notifications';

const SEARCH_DEBOUNCE_MS = 250;

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentUserId: number;
  searchUsers: (q: string) => Promise<UserSearchResult[]>;
  openDirect: (user: UserSearchResult) => Promise<{ id: number }>;
  onOpened: (conversationId: number, user: UserSearchResult) => void;
}

/**
 * 1-on-1 Direct Message starter: debounced KUET classmate search (excluding the signed-in user)
 * that opens or selects the direct conversation immediately on click.
 */
export function NewDirectDialog({ open, onOpenChange, currentUserId, searchUsers, openDirect, onOpened }: Props) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<UserSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [openingUserId, setOpeningUserId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setResults([]);
      setSearching(false);
      setOpeningUserId(null);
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
          if (!cancelled) {
            setResults(found.filter((u) => u.id !== currentUserId));
          }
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
  }, [currentUserId, query, searchUsers]);

  const handleSelect = async (user: UserSearchResult) => {
    if (openingUserId != null) return;
    setOpeningUserId(user.id);
    setError(null);
    try {
      const created = await openDirect(user);
      onOpened(created.id, user);
      onOpenChange(false);
    } catch (err) {
      const message = err instanceof ApiError ? err.message : 'Could not open direct message. Please try again.';
      setError(message);
      toast.error(message);
    } finally {
      setOpeningUserId(null);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="kuet-dialog-overlay fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm" />
        <Dialog.Content className="kuet-dialog-content fixed left-1/2 top-1/2 z-50 flex max-h-[90vh] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl focus:outline-none">
          <div className="flex items-start justify-between gap-4 border-b border-slate-800 p-5">
            <div className="min-w-0">
              <Dialog.Title className="text-2xl font-semibold tracking-[-0.02em] text-white">New DM</Dialog.Title>
              <Dialog.Description className="text-sm text-slate-400">
                Search for a KUET classmate to start or resume a direct message.
              </Dialog.Description>
            </div>
            <Dialog.Close
              aria-label="Close"
              className="rounded-lg p-1.5 text-slate-400 transition-[colors,transform] duration-100 ease-out hover:bg-slate-800 hover:text-white active:scale-[0.97] shrink-0"
            >
              <X className="h-4 w-4" />
            </Dialog.Close>
          </div>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
            <div className="space-y-1.5">
              <label className="relative block">
                <span className="sr-only">Search classmates</span>
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search by name, username or roll"
                  aria-label="Search classmates"
                  autoFocus
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 py-2 pl-9 pr-9 text-sm text-white placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
                />
                {searching && (
                  <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500 motion-safe:animate-spin" aria-label="Searching" />
                )}
              </label>

              {query.trim().length < 2 && (
                <p className="px-1 py-3 text-center text-xs text-slate-500">
                  Type at least 2 characters to search verified KUET students.
                </p>
              )}

              {query.trim().length >= 2 && !searching && results.length === 0 && (
                <p className="px-1 py-3 text-center text-xs text-slate-500">
                  No verified students match “{query.trim()}”.
                </p>
              )}

              {results.length > 0 && (
                <ul className="max-h-64 space-y-0.5 overflow-y-auto rounded-lg border border-slate-800 p-1" aria-label="Classmate search results">
                  {results.map((user) => {
                    const isOpening = openingUserId === user.id;
                    const disabled = openingUserId != null;
                    return (
                      <li key={user.id}>
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() => handleSelect(user)}
                          className={cn(
                            'flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left transition-[colors,transform] duration-100 ease-out active:scale-[0.97] disabled:opacity-50',
                            isOpening ? 'bg-emerald-500/10' : 'hover:bg-slate-800/70',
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
                          {isOpening ? (
                            <Loader2 className="h-4 w-4 text-emerald-400 motion-safe:animate-spin shrink-0" aria-hidden="true" />
                          ) : (
                            <MessageSquarePlus className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
                          )}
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
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
