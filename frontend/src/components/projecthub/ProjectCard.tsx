import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  KanbanSquare,
  Link2,
  ListChecks,
  Loader2,
  MapPin,
  Send,
  Users,
  XCircle,
} from 'lucide-react';
import { CtStatusBadge } from '../cthub/CtStatusBadge';
import { cn, formatExactDateTime } from '../../lib/format';
import { canTransition } from '../../lib/projecthub/projectRules';
import type { AcademicProject, ProjectDetail } from '../../types/projectHub';

export type ProjectActionKind = 'verify' | 'reschedule' | 'cancel' | 'links';

interface Props {
  project: AcademicProject;
  canVerify: boolean;
  canManage: boolean;
  expanded: boolean;
  detail: ProjectDetail | null;
  onToggle: () => void;
  /** Runs an action; resolves true on success so the open panel can close. */
  onAction: (kind: ProjectActionKind, values: Record<string, string>) => Promise<boolean>;
}

const ACTION_LABELS: Record<string, string> = {
  PROPOSED: 'Proposed',
  VERIFIED: 'Approved',
  RESCHEDULED: 'Rescheduled',
  CANCELLED: 'Cancelled',
  LINKS_UPDATED: 'Links updated',
};

/** datetime-local value for an ISO instant, in the browser's zone. */
function toLocalInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function daysLeft(iso: string, now = Date.now()): string {
  const days = Math.ceil((new Date(iso).getTime() - now) / 86_400_000);
  if (days < 0) return 'past due';
  if (days === 0) return 'due today';
  return days === 1 ? 'in 1 day' : `in ${days} days`;
}

const inputClass =
  'min-w-0 rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500/50 focus:outline-none';
const pill =
  'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-[background-color,transform] duration-100 ease-out active:scale-[0.97]';

/** One Project Hub card: deadline, batch, links, and (expanded) the audit trail plus the allowed actions. */
export function ProjectCard({ project: p, canVerify, canManage, expanded, detail, onToggle, onAction }: Props) {
  const [panel, setPanel] = useState<ProjectActionKind | null>(null);
  const [busy, setBusy] = useState(false);
  const [newDue, setNewDue] = useState(() => toLocalInput(p.dueAt));
  const [reason, setReason] = useState('');
  const [room, setRoom] = useState(p.demoRoom ?? '');
  const [submission, setSubmission] = useState(p.submissionLink ?? '');
  const [submittedList, setSubmittedList] = useState(p.submittedListLink ?? '');
  const bodyId = `project-body-${p.id}`;

  const run = async (kind: ProjectActionKind, values: Record<string, string>) => {
    setBusy(true);
    const ok = await onAction(kind, values);
    setBusy(false);
    if (ok) {
      setPanel(null);
      setReason('');
    }
  };

  const submit = (kind: ProjectActionKind) => (event: FormEvent) => {
    event.preventDefault();
    if (kind === 'reschedule') void run(kind, { newDueAt: new Date(newDue).toISOString(), reason, demoRoom: room });
    if (kind === 'cancel') void run(kind, { reason });
    if (kind === 'links') {
      // Send only what changed: an untouched empty field must not be recorded as "removed".
      const values: Record<string, string> = {};
      if (submission.trim() !== (p.submissionLink ?? '')) values.submissionLink = submission.trim();
      if (submittedList.trim() !== (p.submittedListLink ?? '')) values.submittedListLink = submittedList.trim();
      void run(kind, values);
    }
  };

  const live = p.status !== 'CANCELLED';
  const showVerify = canVerify && canTransition(p.status, 'VERIFIED');

  return (
    <article
      aria-labelledby={`project-${p.id}`}
      className={cn('rounded-xl border bg-slate-900/60 p-4', p.status === 'CANCELLED' ? 'border-slate-800/60 opacity-75' : 'border-slate-800')}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="font-mono text-emerald-300">{p.courseCode}</span>
            <span className="rounded-full border border-slate-700 px-2 py-0.5 text-slate-300 tabular-nums">
              {p.targetDepartment}{p.targetYearTerm ? ` ${p.targetYearTerm}` : ''}{p.targetBatch ? ` · ${p.targetBatch}` : ''}
            </span>
            {p.crossDepartment && (
              <span
                className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 font-medium text-amber-200"
                title={`${p.courseDepartment} course taken by ${p.targetDepartment} students`}
              >
                Cross-Dept
              </span>
            )}
          </div>
          <h3 id={`project-${p.id}`} className="mt-1.5 break-words text-base font-semibold text-white">{p.title}</h3>
          <p className="mt-0.5 truncate text-xs text-slate-400" title={p.courseTitle}>{p.courseTitle}</p>
        </div>
        <CtStatusBadge status={p.status} />
      </div>

      <dl className="mt-3 grid gap-x-4 gap-y-1 text-xs text-slate-300 sm:grid-cols-3">
        <div className="flex items-center gap-1.5">
          <CalendarClock className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
          <dt className="sr-only">Due</dt>
          <dd className="tabular-nums"><time dateTime={p.dueAt}>{formatExactDateTime(p.dueAt)}</time> <span className="text-slate-500">· {daysLeft(p.dueAt)}</span></dd>
        </div>
        <div className="flex min-w-0 items-center gap-1.5">
          <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
          <dt className="sr-only">Demo room</dt>
          <dd className="truncate">{p.demoRoom ?? 'Room not set'}</dd>
        </div>
        <div className="flex items-center gap-1.5">
          <Users className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
          <dt className="sr-only">Team size</dt>
          <dd className="tabular-nums">{p.teamSizeMin === p.teamSizeMax ? `${p.teamSizeMin} per team` : `${p.teamSizeMin}–${p.teamSizeMax} per team`}</dd>
        </div>
      </dl>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {p.submissionLink && (
          <a href={p.submissionLink} target="_blank" rel="noopener noreferrer" className={cn(pill, 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20')}>
            <Send className="h-3 w-3" aria-hidden="true" /> Submit Project
          </a>
        )}
        {p.submittedListLink && (
          <a href={p.submittedListLink} target="_blank" rel="noopener noreferrer" className={cn(pill, 'border-sky-500/40 bg-sky-500/10 text-sky-200 hover:bg-sky-500/20')}>
            <ListChecks className="h-3 w-3" aria-hidden="true" /> Submitted List
          </a>
        )}
        {p.linkedPlaygroundId && (
          <Link to={`/playgrounds/${p.linkedPlaygroundId}`} className={cn(pill, 'border-violet-500/40 bg-violet-500/10 text-violet-200 hover:bg-violet-500/20')}>
            <KanbanSquare className="h-3 w-3" aria-hidden="true" /> Open Kanban Playground
          </Link>
        )}
        <span className="text-[11px] text-slate-500">
          {p.assignedTeacher ? `Approver: ${p.assignedTeacher.displayName}` : 'No approver'}
        </span>
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={bodyId}
          onClick={onToggle}
          className="ml-auto inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white"
        >
          {expanded ? 'Hide details' : 'Details'}
          <ChevronDown className={cn('h-3.5 w-3.5 [transition:transform_150ms_ease-out]', expanded && 'rotate-180')} aria-hidden="true" />
        </button>
      </div>

      <div id={bodyId} hidden={!expanded} className="mt-3 space-y-3 border-t border-slate-800 pt-3">
        {p.description && <p className="max-w-[70ch] whitespace-pre-line text-sm text-slate-300">{p.description}</p>}

        {(showVerify || (canManage && live)) && (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Project actions">
            {showVerify && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void run('verify', {})}
                className="inline-flex min-w-[6.5rem] items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 active:scale-[0.97] disabled:opacity-50"
              >
                {busy && panel === null ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
                Approve
              </button>
            )}
            {canManage && live && (['reschedule', 'links', 'cancel'] as const).map((kind) => (
              <button
                key={kind}
                type="button"
                aria-pressed={panel === kind}
                onClick={() => setPanel(panel === kind ? null : kind)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium active:scale-[0.97]',
                  kind === 'cancel' ? 'border-rose-500/40 text-rose-200 hover:bg-rose-500/10' : 'border-slate-700 text-slate-200 hover:bg-slate-800',
                )}
              >
                {kind === 'reschedule' && <><CalendarClock className="h-3.5 w-3.5" aria-hidden="true" /> Reschedule</>}
                {kind === 'links' && <><Link2 className="h-3.5 w-3.5" aria-hidden="true" /> Edit links</>}
                {kind === 'cancel' && <><XCircle className="h-3.5 w-3.5" aria-hidden="true" /> Cancel project</>}
              </button>
            ))}
          </div>
        )}

        {panel === 'reschedule' && (
          <form onSubmit={submit('reschedule')} aria-label="Reschedule project" className="grid gap-2 sm:grid-cols-3">
            <input type="datetime-local" aria-label="New due date" value={newDue} onChange={(e) => setNewDue(e.target.value)} className={cn(inputClass, '[color-scheme:dark] tabular-nums')} />
            <input aria-label="Demo room" value={room} maxLength={100} onChange={(e) => setRoom(e.target.value)} placeholder="Demo room" className={inputClass} />
            <input aria-label="Reason" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="Why it moves" className={inputClass} />
            <button type="submit" disabled={busy || !reason.trim() || !newDue} className="inline-flex min-w-[8rem] items-center justify-center gap-1.5 justify-self-start rounded-lg bg-emerald-600 px-3 py-2 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50 sm:col-span-3">
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />} Save new date
            </button>
          </form>
        )}
        {panel === 'links' && (
          <form onSubmit={submit('links')} aria-label="Edit project links" className="grid gap-2 sm:grid-cols-2">
            <input type="url" aria-label="Submission link" value={submission} maxLength={500} onChange={(e) => setSubmission(e.target.value)} placeholder="https:// submission form (empty to remove)" className={inputClass} />
            <input type="url" aria-label="Submitted list link" value={submittedList} maxLength={500} onChange={(e) => setSubmittedList(e.target.value)} placeholder="https:// submitted list (empty to remove)" className={inputClass} />
            <button type="submit" disabled={busy} className="inline-flex min-w-[8rem] items-center justify-center gap-1.5 justify-self-start rounded-lg bg-emerald-600 px-3 py-2 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50 sm:col-span-2">
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />} Save links
            </button>
          </form>
        )}
        {panel === 'cancel' && (
          <form onSubmit={submit('cancel')} aria-label="Cancel project" className="flex flex-wrap gap-2">
            <input aria-label="Cancellation reason" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="Why it is cancelled" className={cn(inputClass, 'flex-1')} />
            <button type="submit" disabled={busy || !reason.trim()} className="inline-flex min-w-[8rem] items-center justify-center gap-1.5 rounded-lg bg-rose-600 px-3 py-2 text-xs font-medium text-white hover:bg-rose-500 disabled:opacity-50">
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />} Confirm cancel
            </button>
          </form>
        )}

        <section aria-label="Project history">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">History</h4>
          {!detail ? (
            <Loader2 className="mt-2 h-4 w-4 animate-spin text-slate-400" aria-label="Loading history" />
          ) : (
            <ol className="mt-2 space-y-1.5">
              {detail.history.map((h) => (
                <li key={h.id} className="text-xs text-slate-300">
                  <span className="font-medium text-white">{ACTION_LABELS[h.action] ?? h.action}</span>
                  {h.changedBy && <> by {h.changedBy.displayName}</>}
                  {' · '}
                  <time dateTime={h.changedAt} className="tabular-nums text-slate-500">{formatExactDateTime(h.changedAt)}</time>
                  {h.reason && <span className="block text-slate-400">{h.reason}</span>}
                </li>
              ))}
            </ol>
          )}
          {detail?.linkedPlaygroundTitle && (
            <p className="mt-2 inline-flex items-center gap-1 text-xs text-slate-400">
              <ExternalLink className="h-3 w-3" aria-hidden="true" /> Team board: {detail.linkedPlaygroundTitle}
            </p>
          )}
        </section>
      </div>
    </article>
  );
}
