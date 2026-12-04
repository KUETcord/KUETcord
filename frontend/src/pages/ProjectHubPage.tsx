import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FolderGit2, GraduationCap, Loader2, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { ProjectCard, type ProjectActionKind } from '../components/projecthub/ProjectCard';
import { ProposeProjectForm } from '../components/projecthub/ProposeProjectForm';
import { useAuth } from '../context/AuthContext';
import { errorMessage } from '../hooks/useCollabSource';
import { useProjectHubSource } from '../hooks/useProjectHubSource';
import { ApiError } from '../lib/api';
import { cn, pluralize } from '../lib/format';
import { mayManageProject, mayVerifyProject, projectRoles } from '../lib/projecthub/projectRules';
import { KUET_DEPARTMENTS, YEAR_TERM_OPTIONS } from '../lib/yearTerm';
import type { AcademicProject, ProjectDetail } from '../types/projectHub';

const selectClass = 'rounded-lg border border-slate-800 bg-slate-950 px-2 py-2 text-xs text-slate-200';

/**
 * Academic Project Hub (/course-projects): sessional and course projects for a batch, with the CT Hub
 * approval lifecycle. "My Batch" (the user's Year-Term and department) is on by default; "All Terms" opens
 * the department and Year-Term filters, the department defaulting to the user's own. Projects are matched
 * on the batch they target, so a CSE batch's EEE sessional shows up with a Cross-Dept badge.
 */
export function ProjectHubPage() {
  const { user } = useAuth();
  const { source } = useProjectHubSource();
  const [params] = useSearchParams();
  const focusId = Number(params.get('focus')) || null;

  const hasBatch = Boolean(user?.yearTerm);
  const [myBatch, setMyBatch] = useState(hasBatch && focusId === null);
  const [department, setDepartment] = useState((user?.department ?? '').toUpperCase());
  const [yearTerm, setYearTerm] = useState('');
  const [projects, setProjects] = useState<AcademicProject[] | null>(null);
  const [expanded, setExpanded] = useState<number | null>(focusId);
  const [details, setDetails] = useState<Record<number, ProjectDetail>>({});
  const [proposing, setProposing] = useState(false);

  const roles = projectRoles(user);

  useEffect(() => {
    setMyBatch(Boolean(user?.yearTerm) && focusId === null);
    setDepartment((user?.department ?? '').toUpperCase());
  }, [user?.id, user?.yearTerm, user?.department, focusId]);

  const query = useMemo(() => (myBatch && user?.yearTerm
    ? { department: user.department ?? undefined, yearTerm: user.yearTerm }
    : { department: department || undefined, yearTerm: yearTerm || undefined }), [myBatch, user, department, yearTerm]);

  const load = useCallback(async () => {
    try {
      setProjects(await source.list(query));
    } catch (err) {
      setProjects([]);
      toast.error(errorMessage(err, 'Could not load projects'));
    }
  }, [source, query]);

  useEffect(() => {
    setProjects(null);
    void load();
  }, [load]);

  const loadDetail = useCallback(async (id: number) => {
    try {
      const detail = await source.detail(id);
      setDetails((d) => ({ ...d, [id]: detail }));
    } catch {
      /* the card shows its spinner; the list is still usable */
    }
  }, [source]);

  useEffect(() => {
    if (expanded !== null) void loadDetail(expanded);
  }, [expanded, loadDetail]);

  const replace = (updated: AcademicProject) => {
    setProjects((list) => list?.map((p) => (p.id === updated.id ? updated : p)) ?? list);
    void loadDetail(updated.id);
  };

  const act = async (project: AcademicProject, kind: ProjectActionKind, values: Record<string, string>): Promise<boolean> => {
    try {
      const version = project.version;
      const updated = kind === 'verify'
        ? await source.verify(project.id, version)
        : kind === 'reschedule'
          ? await source.reschedule(project.id, { newDueAt: values.newDueAt, reason: values.reason, demoRoom: values.demoRoom, expectedVersion: version })
          : kind === 'cancel'
            ? await source.cancel(project.id, { reason: values.reason, expectedVersion: version })
            : await source.updateLinks(project.id, {
              submissionLink: values.submissionLink,
              submittedListLink: values.submittedListLink,
              expectedVersion: version,
            });
      replace(updated);
      toast.success({ verify: 'Project approved', reschedule: 'Project rescheduled', cancel: 'Project cancelled', links: 'Links saved' }[kind]);
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && /modified/i.test(err.message)) {
        toast.error('Someone else changed this project first. Showing the latest version; check it and try again.');
        await load();
        void loadDetail(project.id);
        return false;
      }
      toast.error(errorMessage(err, 'That did not work'));
      return false;
    }
  };

  const scopeLabel = myBatch && user?.yearTerm ? `${user.yearTerm}${user.department ? ` · ${user.department}` : ''}` : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-white">
            <FolderGit2 className="h-6 w-6 text-emerald-300" aria-hidden="true" /> Project Hub
          </h2>
          <p className="mt-1 max-w-[65ch] text-sm text-slate-400">
            Sessional and course projects: deadlines, demo rooms, submission links and the team&apos;s Kanban board.
          </p>
        </div>
        {roles.canPropose && user && (
          <button
            type="button"
            aria-expanded={proposing}
            aria-controls="propose-project"
            onClick={() => setProposing((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-emerald-500 active:scale-[0.97]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" /> Propose project
          </button>
        )}
      </div>

      {proposing && user && (
        <div id="propose-project">
          <ProposeProjectForm
            source={source}
            user={user}
            crOnly={roles.crOnly}
            onProposed={(created) => {
              setProposing(false);
              setProjects((list) => [...(list ?? []), created].sort((a, b) => a.dueAt.localeCompare(b.dueAt)));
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
            className={cn('inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium active:scale-[0.97]',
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
          className={cn('rounded-full border px-3 py-1 text-xs font-medium active:scale-[0.97]',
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

      {projects === null ? (
        <Loader2 className="h-4 w-4 animate-spin text-slate-400" aria-label="Loading projects" />
      ) : projects.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-800 p-10 text-center">
          <FolderGit2 className="mx-auto mb-3 h-8 w-8 text-slate-500" aria-hidden="true" />
          <p className="text-sm text-slate-300">
            {scopeLabel ? `No projects for ${scopeLabel} yet.` : 'No projects match these filters.'}
          </p>
        </div>
      ) : (
        <>
          <p className="text-xs text-slate-500 tabular-nums">
            {pluralize(projects.length, 'project', 'projects')}{scopeLabel ? ` for ${scopeLabel}` : ''}
          </p>
          <div className="space-y-3" aria-label="Projects">
            {projects.map((p) => (
              <ProjectCard
                key={`${p.id}-${p.version}`}
                project={p}
                canVerify={mayVerifyProject(user, p)}
                canManage={mayManageProject(user, p)}
                expanded={expanded === p.id}
                detail={details[p.id] ?? null}
                onToggle={() => setExpanded(expanded === p.id ? null : p.id)}
                onAction={(kind, values) => act(p, kind, values)}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
