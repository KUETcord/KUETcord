import { useState, type FormEvent } from 'react';
import { CalendarClock, CheckCircle2, ChevronDown, Link2, ListChecks, Loader2, MapPin, Send, XCircle } from 'lucide-react';
import { CtStatusBadge } from '../cthub/CtStatusBadge';
import { cn, formatExactDateTime } from '../../lib/format';
import { canTransition, isSafeHttpUrl } from '../../lib/coursework/courseworkRules';
import { COURSEWORK_COPY, type CourseworkDetail, type CourseworkItem } from '../../types/coursework';
import { EditLinksDialog } from './EditLinksDialog';

export type CourseworkActionKind = 'verify' | 'reschedule' | 'cancel' | 'links';

interface Props {
  item: CourseworkItem;
  canVerify: boolean;
  canManage: boolean;
  expanded: boolean;
  focused?: boolean;
  detail: CourseworkDetail | null;
  onToggle: () => void;
  /** Runs an action; resolves true on success so the open panel or modal can close. */
  onAction: (kind: CourseworkActionKind, values: Record<string, string>) => Promise<boolean>;
}

const ACTION_LABELS: Record<string, string> = {
  PROPOSED: 'Proposed',
  VERIFIED: 'Approved',
  RESCHEDULED: 'Rescheduled',
  CANCELLED: 'Cancelled',
  LINKS_UPDATED: 'Links updated',
};

function toLocalInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "in 3 days", "due today", "past due": the urgency students scan for. */
export function relativeDue(iso: string, now = Date.now()): string {
  const days = Math.ceil((new Date(iso).getTime() - now) / 86_400_000);
  if (days < 0) return 'past due';
  if (days === 0) return 'due today';
  return days === 1 ? 'in 1 day' : `in ${days} days`;
}

const inputClass =
  'min-w-0 rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500/50 focus:outline-none';
const pill =
  'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-[background-color,transform] duration-100 ease-out active:scale-[0.97]';

/** One Assignment or Presentation card: deadline, room, batch, safe link pills, and (expanded) history and actions. */
export function CourseworkCard({ item: c, canVerify, canManage, expanded, focused, detail, onToggle, onAction }: Props) {
  const copy = COURSEWORK_COPY[c.workType];
  const [panel, setPanel] = useState<'reschedule' | 'cancel' | null>(null);
  const [linksOpen, setLinksOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [newDue, setNewDue] = useState(() => toLocalInput(c.dueAt));
  const [reason, setReason] = useState('');
  const [room, setRoom] = useState(c.locationOrRoom ?? '');
  const bodyId = `coursework-body-${c.id}`;

  const run = async (kind: CourseworkActionKind, values: Record<string, string>) => {
    setBusy(true);
    const ok = await onAction(kind, values);
    setBusy(false);
    if (ok) {
      setPanel(null);
      setReason('');
    }
    return ok;
  };

  const submit = (kind: 'reschedule' | 'cancel') => (event: FormEvent) => {
    event.preventDefault();
    if (kind === 'reschedule') void run(kind, { newDueAt: new Date(newDue).toISOString(), reason, locationOrRoom: room });
    else void run(kind, { reason });
  };

  const live = c.status !== 'CANCELLED';
  const showVerify = canVerify && canTransition(c.status, 'VERIFIED');

  return (
    <article
      aria-labelledby={`coursework-${c.id}`}
      className={cn(
        'rounded-xl border bg-slate-900/60 p-4',
        c.status === 'CANCELLED' ? 'border-slate-800/60 opacity-75' : focused ? 'border-emerald-500/50' : 'border-slate-800',
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="font-mono text-emerald-300">{c.courseCode}</span>
            <span className="rounded-full border border-slate-700 px-2 py-0.5 text-slate-300 tabular-nums">
              {c.targetDepartment}{c.targetYearTerm ? ` ${c.targetYearTerm}` : ''}{c.targetBatch ? ` · ${c.targetBatch}` : ''}
            </span>
            {c.crossDepartment && (
              <span
                className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 font-medium text-amber-200"
                title={`${c.courseDepartment} course taken by ${c.targetDepartment} students`}
              >
                Cross-Dept
              </span>
            )}
          </div>
          <h3 id={`coursework-${c.id}`} className="mt-1.5 text-base font-semibold text-white [overflow-wrap:anywhere]">{c.title}</h3>
          <p className="mt-0.5 truncate text-xs text-slate-400" title={c.courseTitle}>{c.courseTitle}</p>
        </div>
        <CtStatusBadge status={c.status} />
      </div>

      <dl className="mt-3 grid gap-x-4 gap-y-1 text-xs text-slate-300 sm:grid-cols-2">
        <div className="flex items-center gap-1.5">
          <CalendarClock className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
          <dt className="sr-only">{c.workType === 'PRESENTATION' ? 'Presentation time' : 'Due'}</dt>
          <dd className="tabular-nums">
            <time dateTime={c.dueAt}>{formatExactDateTime(c.dueAt)}</time> <span className="text-slate-500">· {relativeDue(c.dueAt)}</span>
          </dd>
        </div>
        <div className="flex min-w-0 items-center gap-1.5">
          <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
          <dt className="sr-only">{copy.roomLabel}</dt>
          <dd className="truncate" title={c.locationOrRoom ?? undefined}>
            {c.locationOrRoom ?? (c.workType === 'PRESENTATION' ? 'Room not set' : 'Online submission')}
          </dd>
        </div>
      </dl>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {isSafeHttpUrl(c.submissionLink) && (
          <a href={c.submissionLink} target="_blank" rel="noopener noreferrer" className={cn(pill, 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20')}>
            <Send className="h-3 w-3" aria-hidden="true" /> {copy.submit}
          </a>
        )}
        {isSafeHttpUrl(c.submittedListLink) && (
          <a href={c.submittedListLink} target="_blank" rel="noopener noreferrer" className={cn(pill, 'border-sky-500/40 bg-sky-500/10 text-sky-200 hover:bg-sky-500/20')}>
            <ListChecks className="h-3 w-3" aria-hidden="true" /> Submitted List
          </a>
        )}
        <span className="min-w-0 truncate text-[11px] text-slate-500">
          {c.assignedTeacher ? `Approver: ${c.assignedTeacher.displayName}` : 'No approver'}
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
        {c.description && <p className="max-w-[70ch] whitespace-pre-line text-sm text-slate-300 [overflow-wrap:anywhere]">{c.description}</p>}

        {(showVerify || (canManage && live)) && (
          <div className="flex flex-wrap gap-2" role="group" aria-label={`${copy.noun} actions`}>
            {showVerify && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void run('verify', {})}
                className="inline-flex min-w-[6.5rem] items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                {busy && panel === null ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
                Approve
              </button>
            )}
            {canManage && live && (
              <>
                <button type="button" aria-pressed={panel === 'reschedule'} onClick={() => setPanel(panel === 'reschedule' ? null : 'reschedule')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800">
                  <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" /> Reschedule
                </button>
                <button type="button" onClick={() => setLinksOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800">
                  <Link2 className="h-3.5 w-3.5" aria-hidden="true" /> Edit Links
                </button>
                <button type="button" aria-pressed={panel === 'cancel'} onClick={() => setPanel(panel === 'cancel' ? null : 'cancel')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 px-3 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-500/10">
                  <XCircle className="h-3.5 w-3.5" aria-hidden="true" /> Cancel {copy.noun}
                </button>
              </>
            )}
          </div>
        )}

        {panel === 'reschedule' && (
          <form onSubmit={submit('reschedule')} aria-label={`Reschedule ${copy.noun}`} className="grid gap-2 sm:grid-cols-3">
            <input type="datetime-local" aria-label="New date and time" value={newDue} onChange={(e) => setNewDue(e.target.value)} className={cn(inputClass, '[color-scheme:dark] tabular-nums')} />
            <input aria-label={copy.roomLabel} value={room} maxLength={100} onChange={(e) => setRoom(e.target.value)} placeholder={copy.roomLabel} className={inputClass} />
            <input aria-label="Reason" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="Why it moves" className={inputClass} />
            <button type="submit" disabled={busy || !reason.trim() || !newDue} className="inline-flex min-w-[8rem] items-center justify-center gap-1.5 justify-self-start rounded-lg bg-emerald-600 px-3 py-2 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50 sm:col-span-3">
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />} Save new date
            </button>
          </form>
        )}
        {panel === 'cancel' && (
          <form onSubmit={submit('cancel')} aria-label={`Cancel ${copy.noun}`} className="flex flex-wrap gap-2">
            <input aria-label="Cancellation reason" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="Why it is cancelled" className={cn(inputClass, 'flex-1')} />
            <button type="submit" disabled={busy || !reason.trim()} className="inline-flex min-w-[8rem] items-center justify-center gap-1.5 rounded-lg bg-rose-600 px-3 py-2 text-xs font-medium text-white hover:bg-rose-500 disabled:opacity-50">
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />} Confirm cancel
            </button>
          </form>
        )}

        <section aria-label={`${copy.noun} history`}>
          <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">History</h4>
          {!detail ? (
            <Loader2 className="mt-2 h-4 w-4 animate-spin text-slate-400" aria-label="Loading history" />
          ) : detail.history.length === 0 ? (
            <p className="mt-2 text-xs text-slate-500">No changes recorded yet.</p>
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
        </section>
      </div>

      {canManage && live && (
        <EditLinksDialog item={c} open={linksOpen} onOpenChange={setLinksOpen} onSave={(values) => run('links', values)} />
      )}
    </article>
  );
}
