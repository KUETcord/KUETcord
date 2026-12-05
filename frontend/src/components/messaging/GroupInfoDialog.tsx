import { useEffect, useState } from 'react';
import { Link, useInRouterContext } from 'react-router-dom';
import * as Dialog from '@radix-ui/react-dialog';
import { Crown, Loader2, Shield, X } from 'lucide-react';
import { ApiError } from '../../lib/api';
import { cn, pluralize } from '../../lib/format';
import { UserAvatar } from '../common/UserAvatar';
import type { ConversationMember, GroupRole } from '../../types/messaging';
import { MAX_TITLE_LENGTH } from './CreateGroupDialog';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  members: ConversationMember[];
  myRole: GroupRole | null;
  currentUserId: number;
  onRename: (title: string) => Promise<void>;
}

const ROLE_ORDER: Record<GroupRole, number> = { GROUP_OWNER: 0, GROUP_ADMIN: 1, GROUP_MEMBER: 2 };

/** Group DM details: rename (owner/admin only, as enforced by the server) and the member list with roles. */
export function GroupInfoDialog({ open, onOpenChange, title, members, myRole, currentUserId, onRename }: Props) {
  const inRouter = useInRouterContext();
  const [draft, setDraft] = useState(title);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canRename = myRole === 'GROUP_OWNER' || myRole === 'GROUP_ADMIN';

  useEffect(() => {
    if (open) {
      setDraft(title);
      setError(null);
    }
  }, [open, title]);

  const trimmed = draft.trim();
  const changed = trimmed !== title && trimmed.length > 0 && trimmed.length <= MAX_TITLE_LENGTH;
  const sorted = [...members].sort(
    (a, b) => ROLE_ORDER[a.groupRole] - ROLE_ORDER[b.groupRole] || (a.displayName ?? '').localeCompare(b.displayName ?? ''),
  );

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!changed || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onRename(trimmed);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not rename the group.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="kuet-dialog-overlay fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm" />
        <Dialog.Content className="kuet-dialog-content fixed left-1/2 top-1/2 z-50 flex max-h-[90vh] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl focus:outline-none">
          <div className="flex items-start justify-between gap-4 border-b border-slate-800 p-5">
            <div className="min-w-0">
              <Dialog.Title className="truncate text-lg font-semibold tracking-tight text-white" title={title}>
                {title}
              </Dialog.Title>
              <Dialog.Description className="text-sm text-slate-400 tabular-nums">
                Group DM · {pluralize(members.length, 'member', 'members')}
              </Dialog.Description>
            </div>
            <Dialog.Close aria-label="Close" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white shrink-0">
              <X className="h-4 w-4" />
            </Dialog.Close>
          </div>

          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
            {canRename && (
              <form onSubmit={save} className="space-y-1.5">
                <label htmlFor="group-name" className="flex items-center justify-between text-xs font-medium text-slate-300">
                  <span>Group name</span>
                  <span className={cn('tabular-nums', draft.length > MAX_TITLE_LENGTH ? 'text-rose-400' : 'text-slate-500')}>
                    {draft.length} / {MAX_TITLE_LENGTH}
                  </span>
                </label>
                <div className="flex gap-2">
                  <input
                    id="group-name"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!changed || saving}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500 shrink-0"
                  >
                    {saving && <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />}
                    Rename
                  </button>
                </div>
                {error && (
                  <p role="alert" className="text-xs text-rose-300">
                    {error}
                  </p>
                )}
              </form>
            )}

            <section aria-label="Members" className="space-y-1">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Members</h3>
              <ul className="space-y-0.5">
                {sorted.map((member) => {
                  const name = member.displayName ?? member.username ?? 'Unknown user';
                  const rowContent = (
                    <>
                      <UserAvatar
                        name={name}
                        avatarUrl={member.avatarUrl}
                        className="h-8 w-8 bg-slate-800 text-[11px] text-slate-300"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm text-slate-100" title={name}>
                          {name}
                          {member.userId === currentUserId && <span className="text-slate-500"> (you)</span>}
                        </span>
                        {member.username && <span className="block truncate text-[11px] text-slate-500">@{member.username}</span>}
                      </span>
                      {member.groupRole === 'GROUP_OWNER' && (
                        <span className="inline-flex items-center gap-1 rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300 shrink-0">
                          <Crown className="h-3 w-3" aria-hidden="true" /> Owner
                        </span>
                      )}
                      {member.groupRole === 'GROUP_ADMIN' && (
                        <span className="inline-flex items-center gap-1 rounded bg-sky-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300 shrink-0">
                          <Shield className="h-3 w-3" aria-hidden="true" /> Admin
                        </span>
                      )}
                    </>
                  );
                  const rowClass =
                    'flex items-center gap-3 rounded-lg px-2 py-1.5 transition-colors duration-100 hover:bg-slate-800/70';
                  return (
                    <li key={member.userId}>
                      {inRouter ? (
                        <Link to={`/users/${member.userId}`} onClick={() => onOpenChange(false)} className={rowClass}>
                          {rowContent}
                        </Link>
                      ) : (
                        <a href={`/users/${member.userId}`} onClick={() => onOpenChange(false)} className={rowClass}>
                          {rowContent}
                        </a>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
