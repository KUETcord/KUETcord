import { useEffect, useState } from 'react';
import { Loader2, Search, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { Avatar } from '../collab/Avatar';
import { errorMessage } from '../../hooks/useCollabSource';
import type { CollabSource } from '../../lib/collab/collabSource';
import type { PersonResult, PlaygroundMember, PlaygroundRole } from '../../types/collab';

interface Props {
  playgroundId: number;
  source: CollabSource;
  members: PlaygroundMember[];
  onInvited: (members: PlaygroundMember[]) => void;
}

/** LEAD-only: find a student in the directory and add them as a CONTRIBUTOR or VIEWER. */
export function InviteTeammate({ playgroundId, source, members, onInvited }: Props) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PersonResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [role, setRole] = useState<PlaygroundRole>('CONTRIBUTOR');
  const [inviting, setInviting] = useState<number | null>(null);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      return undefined;
    }
    let cancelled = false;
    const id = window.setTimeout(() => {
      setSearching(true);
      source.searchPeople(q)
        .then((found) => { if (!cancelled) setResults(found); })
        .catch(() => { if (!cancelled) setResults([]); })
        .finally(() => { if (!cancelled) setSearching(false); });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [query, source]);

  const memberIds = new Set(members.map((m) => m.userId));
  const candidates = results.filter((p) => !memberIds.has(p.id));

  const invite = async (person: PersonResult) => {
    setInviting(person.id);
    try {
      const updated = await source.inviteMember(playgroundId, person.id, role);
      onInvited(updated);
      toast.success(`${person.displayName} joined as ${role.toLowerCase()}`);
      setQuery('');
    } catch (err) {
      toast.error(errorMessage(err, 'Could not invite them'));
    } finally {
      setInviting(null);
    }
  };

  return (
    <section aria-label="Invite a teammate" className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[12rem] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" aria-hidden="true" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search students by name or username"
            aria-label="Search students to invite"
            className="w-full rounded-lg border border-slate-800 bg-slate-950 py-2 pl-8 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500/50 focus:outline-none"
          />
        </div>
        <select
          aria-label="Invite as"
          value={role}
          onChange={(e) => setRole(e.target.value as PlaygroundRole)}
          className="rounded-lg border border-slate-800 bg-slate-950 px-2 py-2 text-xs text-slate-200"
        >
          <option value="CONTRIBUTOR">Contributor</option>
          <option value="VIEWER">Viewer (read-only)</option>
        </select>
        {searching && <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400" aria-label="Searching" />}
      </div>

      {query.trim().length >= 2 && !searching && candidates.length === 0 && (
        <p className="mt-2 text-xs text-slate-500">No students found who are not already in this playground.</p>
      )}
      {candidates.length > 0 && (
        <ul className="mt-2 divide-y divide-slate-800" aria-label="Students to invite">
          {candidates.map((person) => (
            <li key={person.id} className="flex items-center gap-2 py-2">
              <Avatar name={person.displayName} size="xs" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-slate-100">{person.displayName}</p>
                <p className="truncate text-[11px] text-slate-500">
                  @{person.username}{person.department ? ` · ${person.department}` : ''}{person.batch ? ` ${person.batch}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => invite(person)}
                disabled={inviting !== null}
                aria-label={`Invite ${person.displayName}`}
                className="inline-flex min-w-[5rem] shrink-0 items-center justify-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                {inviting === person.id
                  ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  : <UserPlus className="h-3 w-3" aria-hidden="true" />}
                Invite
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
