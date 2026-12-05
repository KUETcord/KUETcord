import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { SendHorizontal } from 'lucide-react';
import { cn } from '../../lib/format';
import { UserAvatar } from '../common/UserAvatar';
import type { ConversationMember } from '../../types/messaging';
import type { UserSearchResult } from '../../types/notifications';

export const MAX_MESSAGE_LENGTH = 2_000;
const COUNTER_THRESHOLD = 1_800;
const MENTION_TRIGGER_RE = /(?:^|[^\w@.])@([A-Za-z0-9._-]*)$/;
const SEARCH_DEBOUNCE_MS = 120;

interface ActiveMention {
  start: number;
  end: number;
  query: string;
}

function detectMention(text: string, caret: number): ActiveMention | null {
  const before = text.slice(0, caret);
  const match = MENTION_TRIGGER_RE.exec(before);
  if (!match) return null;
  const query = match[1] ?? '';
  const start = caret - query.length - 1;
  return { start, end: caret, query };
}

interface Props {
  disabled?: boolean;
  placeholder: string;
  onSend: (content: string) => void;
  onTyping: () => void;
  onSearchUsers?: (query: string) => Promise<UserSearchResult[]>;
  mentionableMembers?: ConversationMember[];
  /**
   * When true (DIRECT and GROUP_DM conversations), strictly filter @mention autocomplete
   * against `mentionableMembers` and NEVER invoke global `onSearchUsers`.
   */
  restrictMentionsToMembers?: boolean;
  currentUserId?: number;
}

/** Enter sends, Shift+Enter adds a line. Supports live @mention autocomplete with keyboard navigation. */
export function MessageComposer({
  disabled,
  placeholder,
  onSend,
  onTyping,
  onSearchUsers,
  mentionableMembers = [],
  restrictMentionsToMembers = false,
  currentUserId,
}: Props) {
  const [draft, setDraft] = useState('');
  const [mention, setMention] = useState<ActiveMention | null>(null);
  const [remoteResults, setRemoteResults] = useState<UserSearchResult[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const length = draft.length;
  const tooLong = length > MAX_MESSAGE_LENGTH;
  const canSend = !disabled && draft.trim().length > 0 && !tooLong;

  const localResults = useMemo<UserSearchResult[]>(() => {
    if (!mention) return [];
    const needle = mention.query.toLowerCase();
    return mentionableMembers
      .filter((m) => m.username && m.userId !== currentUserId)
      .filter(
        (m) =>
          needle.length === 0 ||
          (m.username ?? '').toLowerCase().startsWith(needle) ||
          (m.displayName ?? '').toLowerCase().includes(needle),
      )
      .map((m) => ({
        id: m.userId,
        displayName: m.displayName ?? m.username ?? 'Unknown',
        username: m.username,
        department: null,
        batch: null,
        avatarUrl: m.avatarUrl ?? null,
      }));
  }, [mention, mentionableMembers, currentUserId]);

  useEffect(() => {
    if (!mention || restrictMentionsToMembers || !onSearchUsers) {
      setRemoteResults([]);
      return undefined;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      onSearchUsers(mention.query)
        .then((users) => {
          if (!cancelled) setRemoteResults(users.filter((u) => Boolean(u.username)));
        })
        .catch(() => {
          if (!cancelled) setRemoteResults([]);
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [mention, restrictMentionsToMembers, onSearchUsers]);

  const suggestions = useMemo<UserSearchResult[]>(() => {
    if (!mention) return [];
    const candidates = restrictMentionsToMembers ? localResults : [...remoteResults, ...localResults];
    const seen = new Set<number>();
    const merged: UserSearchResult[] = [];
    for (const candidate of candidates) {
      if (!candidate.username || seen.has(candidate.id)) continue;
      if (currentUserId != null && candidate.id === currentUserId) continue;
      seen.add(candidate.id);
      merged.push(candidate);
      if (merged.length >= 8) break;
    }
    return merged;
  }, [mention, restrictMentionsToMembers, remoteResults, localResults, currentUserId]);

  useEffect(() => {
    setActiveIndex(0);
  }, [mention?.query, suggestions.length]);

  const dropdownOpen = Boolean(mention && suggestions.length > 0);

  const selectSuggestion = (user: UserSearchResult) => {
    if (!mention || !user.username) return;
    const insertion = `@${user.username} `;
    const nextDraft = `${draft.slice(0, mention.start)}${insertion}${draft.slice(mention.end)}`;
    const nextCaret = mention.start + insertion.length;
    setDraft(nextDraft);
    setMention(null);
    setRemoteResults([]);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(nextCaret, nextCaret);
      }
    });
  };

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (!canSend) return;
    onSend(draft);
    setDraft('');
    setMention(null);
    setRemoteResults([]);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (dropdownOpen) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setActiveIndex((prev) => (prev + 1) % suggestions.length);
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setActiveIndex((prev) => (prev - 1 + suggestions.length) % suggestions.length);
        return;
      }
      if ((event.key === 'Enter' && !event.shiftKey) || event.key === 'Tab') {
        event.preventDefault();
        const chosen = suggestions[activeIndex] ?? suggestions[0];
        if (chosen) selectSuggestion(chosen);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        setMention(null);
        return;
      }
    }

    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      submit();
      event.preventDefault();
    }
  };

  const syncMentionAtCaret = (value: string, caret: number) => {
    setMention(detectMention(value, caret));
  };

  return (
    <form onSubmit={submit} className="relative border-t border-slate-800 bg-slate-900/60 p-3">
      {dropdownOpen && (
        <div
          role="listbox"
          aria-label="Mention suggestions"
          className="absolute bottom-full left-3 right-3 z-30 mb-1.5 max-h-60 overflow-y-auto rounded-xl border border-slate-700 bg-slate-900 p-1 shadow-2xl"
        >
          {suggestions.map((user, idx) => {
            const active = idx === activeIndex;
            return (
              <button
                key={user.id}
                type="button"
                role="option"
                aria-selected={active}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => selectSuggestion(user)}
                className={cn(
                  'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors duration-100',
                  active ? 'bg-emerald-500/15 text-white' : 'text-slate-200 hover:bg-slate-800/80',
                )}
              >
                <UserAvatar
                  name={user.displayName}
                  avatarUrl={user.avatarUrl}
                  className="h-7 w-7 border border-slate-700 bg-slate-800 text-[11px] text-slate-200"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-white">{user.displayName}</span>
                  <span className="block truncate text-xs text-slate-400">@{user.username}</span>
                </span>
                {(user.department || user.batch) && (
                  <span className="shrink-0 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-400">
                    {[user.department, user.batch].filter(Boolean).join(' · ')}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      <div className="flex items-end gap-2">
        <label htmlFor="chat-composer" className="sr-only">
          Message
        </label>
        <textarea
          ref={textareaRef}
          id="chat-composer"
          rows={1}
          value={draft}
          disabled={disabled}
          placeholder={placeholder}
          aria-autocomplete="list"
          aria-expanded={dropdownOpen}
          onChange={(event) => {
            const value = event.target.value;
            setDraft(value);
            syncMentionAtCaret(value, event.target.selectionStart ?? value.length);
            if (value.length > 0) onTyping();
          }}
          onClick={(event) => {
            const target = event.currentTarget;
            syncMentionAtCaret(target.value, target.selectionStart ?? target.value.length);
          }}
          onKeyDown={onKeyDown}
          className="max-h-40 min-h-[40px] min-w-0 flex-1 resize-none rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500/60 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={!canSend}
          aria-label="Send message"
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white transition-transform duration-100 ease-out hover:bg-emerald-500 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <SendHorizontal className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      {length >= COUNTER_THRESHOLD && (
        <p className={cn('mt-1.5 text-right text-[11px] tabular-nums', tooLong ? 'text-rose-400' : 'text-slate-500')}>
          {new Intl.NumberFormat('en-US').format(length)} / {new Intl.NumberFormat('en-US').format(MAX_MESSAGE_LENGTH)}
        </p>
      )}
    </form>
  );
}
