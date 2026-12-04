import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ClipboardList, GraduationCap, Loader2, Plus, Presentation } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { errorMessage } from '../../hooks/useCollabSource';
import { useCourseworkSource } from '../../hooks/useCourseworkSource';
import { ApiError } from '../../lib/api';
import { courseworkRoles, mayManage, mayVerify } from '../../lib/coursework/courseworkRules';
import { cn, pluralize } from '../../lib/format';
import { KUET_DEPARTMENTS, YEAR_TERM_OPTIONS } from '../../lib/yearTerm';
import { COURSEWORK_COPY, type CourseworkDetail, type CourseworkItem, type CourseworkType } from '../../types/coursework';
import { CourseworkCard, type CourseworkActionKind } from './CourseworkCard';
import { ProposeCourseworkForm } from './ProposeCourseworkForm';

const selectClass = 'rounded-lg border border-slate-800 bg-slate-950 px-2 py-2 text-xs text-slate-200';

/**
 * Assignment Hub (/assignments) and Presentation Hub (/presentations): one view, two work types.
 * "My Batch" (the user's Year-Term and department) is on by default; "All Terms" opens department and
 * Year-Term filters, the department defaulting to the user's own. Items match the batch they target, so a
 * CSE batch's EEE sessional work shows up with a Cross-Dept badge. `?focus=<id>` (calendar and notification
 * links) opens that item.
 */
export function CourseworkHubView({ workType }: { workType: CourseworkType }) {
  const copy = COURSEWORK_COPY[workType];
  const { user } = useAuth();
  const { source } = useCourseworkSource();
  const [params] = useSearchParams();
  const focusId = Number(params.get('focus')) || null;

  const hasBatch = Boolean(user?.yearTerm);
  const [myBatch, setMyBatch] = useState(hasBatch && focusId === null);
  const [department, setDepartment] = useState((user?.department ?? '').toUpperCase());
  const [yearTerm, setYearTerm] = useState('');
  const [items, setItems] = useState<CourseworkItem[] | null>(null);
  const [expanded, setExpanded] = useState<number | null>(focusId);
  const [details, setDetails] = useState<Record<number, CourseworkDetail>>({});
  const [proposing, setProposing] = useState(false);
  const roles = courseworkRoles(user);

  useEffect(() => {
    setMyBatch(Boolean(user?.yearTerm) && focusId === null);
    setDepartment((user?.department ?? '').toUpperCase());
    setExpanded(focusId);
  }, [user?.id, user?.yearTerm, user?.department, focusId, workType]);

  const query = useMemo(() => (myBatch && user?.yearTerm
    ? { type: workType, department: user.department ?? undefined, yearTerm: user.yearTerm }
    : { type: workType, department: department || undefined, yearTerm: yearTerm || undefined }),
  [myBatch, user, department, yearTerm, workType]);

  const load = useCallback(async () => {
    try {
      setItems(await source.list(query));
    } catch (err) {
      setItems([]);
      toast.error(errorMessage(err, `Could not load ${copy.plural}`));
    }
  }, [source, query, copy.plural]);

  useEffect(() => {
    setItems(null);
    void load();
  }, [load]);

  const loadDetail = useCallback(async (id: number) => {
    try {
      const detail = await source.detail(id);
      setDetails((d) => ({ ...d, [id]: detail }));
    } catch {
      /* the card keeps its spinner; the list stays usable */
    }
  }, [source]);

  useEffect(() => {
    if (expanded !== null) void loadDetail(expanded);
  }, [expanded, loadDetail]);

  const act = async (item: CourseworkItem, kind: CourseworkActionKind, values: Record<string, string>): Promise<boolean> => {
    try {
      const version = item.version;
      const updated = kind === 'verify'
        ? await source.verify(item.id, version)
        : kind === 'reschedule'
          ? await source.reschedule(item.id, { newDueAt: values.newDueAt, reason: values.reason, locationOrRoom: values.locationOrRoom, expectedVersion: version })
          : kind === 'cancel'
            ? await source.cancel(item.id, { reason: values.reason, expectedVersion: version })
            : await source.updateLinks(item.id, { ...values, expectedVersion: version });
      setItems((list) => list?.map((i) => (i.id === updated.id ? updated : i)) ?? list);
      void loadDetail(updated.id);
      toast.success({ verify: 'Approved', reschedule: 'Rescheduled', cancel: 'Cancelled', links: 'Links saved' }[kind]);
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && /modified/i.test(err.message)) {
        toast.error(`Someone else changed this ${copy.noun} first. Showing the latest version; check it and try again.`);
        await load();
        void loadDetail(item.id);
        return false;
      }
      toast.error(errorMessage(err, 'That did not work'));
      return false;
    }
  };

  const Icon = workType === 'PRESENTATION' ? Presentation : ClipboardList;
  const scopeLabel = myBatch && user?.yearTerm ? `${user.yearTerm}${user.department ? ` · ${user.department}` : ''}` : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-white">
            <Icon className="h-6 w-6 shrink-0 text-emerald-300" aria-hidden="true" /> {copy.hub}
          </h2>
          <p className="mt-1 max-w-[65ch] text-sm text-slate-400">{copy.intro}</p>
        </div>
        {roles.canPropose && user && (
          <button
            type="button"
            aria-expanded={proposing}
            aria-controls="propose-coursework"
            onClick={() => setProposing((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-emerald-500"
          >
            <Plus className="h-4 w-4" aria-hidden="true" /> Propose {copy.noun}
          </button>
        )}
      </div>

      {proposing && user && (
        <div id="propose-coursework">
          <ProposeCourseworkForm
            workType={workType}
            source={source}
            user={user}
            crOnly={roles.crOnly}
            onProposed={(created) => {
              setProposing(false);
              setItems((list) => [...(list ?? []), created].sort((a, b) => a.dueAt.localeCompare(b.dueAt)));
            }}
          />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {hasBatch && user?.yearTerm && (
          <button
            type="button"
            aria-pressed={myBatch}
            onClick={() => setMyBatch(true)}
            className={cn('inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium',
              myBatch ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200' : 'border-slate-800 text-slate-400 hover:text-slate-200')}
          >
            <GraduationCap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="tabular-nums">My Batch ({user.yearTerm}{user.department ? ` · ${user.department}` : ''})</span>
          </button>
        )}
        <button
          type="button"
          aria-pressed={!myBatch}
          onClick={() => setMyBatch(false)}
          className={cn('rounded-full border px-3 py-1 text-xs font-medium',
            !myBatch ? 'border-sky-500/50 bg-sky-500/15 text-sky-200' : 'border-slate-800 text-slate-400 hover:text-slate-200')}
        >
          All Terms
        </button>
        {!myBatch && (
          <>
            <select aria-label="Department" value={department} onChange={(e) => setDepartment(e.target.value)} className={selectClass}>
              <option value="">All departments</option>
              {KUET_DEPARTMENTS.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
            <select aria-label="Year-Term filter" value={yearTerm} onChange={(e) => setYearTerm(e.target.value)} className={selectClass}>
              <option value="">All Year-Terms</option>
              {YEAR_TERM_OPTIONS.map((o) => <option key={o.code} value={o.code}>{o.shortLabel}</option>)}
            </select>
          </>
        )}
      </div>

      {items === null ? (
        <Loader2 className="h-4 w-4 animate-spin text-slate-400" aria-label={`Loading ${copy.plural}`} />
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-800 p-10 text-center">
          <Icon className="mx-auto mb-3 h-8 w-8 text-slate-500" aria-hidden="true" />
          <p className="text-sm text-slate-300">
            {scopeLabel ? `No ${copy.plural} for ${scopeLabel} yet.` : `No ${copy.plural} match these filters.`}
          </p>
          {roles.canPropose && <p className="mt-1 text-xs text-slate-500">Use “Propose {copy.noun}” to add one for teacher approval.</p>}
        </div>
      ) : (
        <>
          <p className="text-xs text-slate-500 tabular-nums">
            {pluralize(items.length, copy.noun, copy.plural)}{scopeLabel ? ` for ${scopeLabel}` : ''}
          </p>
          <div className="space-y-3" aria-label={copy.hub}>
            {items.map((i) => (
              <CourseworkCard
                key={`${i.id}-${i.version}`}
                item={i}
                canVerify={mayVerify(user, i)}
                canManage={mayManage(user, i)}
                expanded={expanded === i.id}
                focused={focusId === i.id}
                detail={details[i.id] ?? null}
                onToggle={() => setExpanded(expanded === i.id ? null : i.id)}
                onAction={(kind, values) => act(i, kind, values)}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
