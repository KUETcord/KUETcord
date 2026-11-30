import { useEffect, useState, type FormEvent } from 'react';
import { FolderPlus, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { errorMessage } from '../../hooks/useCollabSource';
import { cn } from '../../lib/format';
import type { ProjectHubSource } from '../../lib/projecthub/projectHubSource';
import { KUET_DEPARTMENTS, YEAR_TERM_OPTIONS } from '../../lib/yearTerm';
import type { CourseOffering, TeacherSummary, UserSummary } from '../../types/domain';
import type { AcademicProject } from '../../types/projectHub';

interface Props {
  source: ProjectHubSource;
  user: UserSummary;
  /** A CR without a staff role: the target department is locked to their own. */
  crOnly: boolean;
  onProposed: (project: AcademicProject) => void;
}

const inputClass =
  'min-w-0 rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500/50 focus:outline-none';

function defaultDue(): string {
  const d = new Date(Date.now() + 14 * 86_400_000);
  d.setHours(17, 0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Propose a course project for teacher approval: Year-Term course selector (any department, so a CSE
 * batch can pick an EEE sessional), the approving teacher, the target batch, deadline, room and links.
 */
export function ProposeProjectForm({ source, user, crOnly, onProposed }: Props) {
  const [yearTerm, setYearTerm] = useState(user.yearTerm ?? '');
  const [courses, setCourses] = useState<CourseOffering[]>([]);
  const [teachers, setTeachers] = useState<TeacherSummary[]>([]);
  const [courseId, setCourseId] = useState('');
  const [teacherId, setTeacherId] = useState('');
  const [title, setTitle] = useState('');
  const [due, setDue] = useState(defaultDue);
  const [room, setRoom] = useState('');
  const [teamMin, setTeamMin] = useState('2');
  const [teamMax, setTeamMax] = useState('4');
  const [department, setDepartment] = useState((user.department ?? 'CSE').toUpperCase());
  const [submissionLink, setSubmissionLink] = useState('');
  const [saving, setSaving] = useState(false);

  // Every course, from any department and term: a batch often takes another department's sessional
  // (CSE 3-2 students in EEE 3110). Courses of the chosen Year-Term are listed first.
  useEffect(() => {
    source.courses().then(setCourses).catch(() => setCourses([]));
  }, [source]);
  const orderedCourses = [...courses].sort((a, b) =>
    Number((b.yearTerm ?? '') === yearTerm) - Number((a.yearTerm ?? '') === yearTerm) || a.courseCode.localeCompare(b.courseCode));

  useEffect(() => {
    source.teachers().then(setTeachers).catch(() => setTeachers([]));
  }, [source]);

  const selectedCourse = courses.find((c) => String(c.id) === courseId);
  const crossDept = selectedCourse && selectedCourse.department.toUpperCase() !== department;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!courseId || !teacherId || !title.trim()) return;
    setSaving(true);
    try {
      const created = await source.propose({
        courseOfferingId: Number(courseId),
        teacherId: Number(teacherId),
        title: title.trim(),
        dueAt: new Date(due).toISOString(),
        demoRoom: room.trim() || undefined,
        teamSizeMin: Number(teamMin),
        teamSizeMax: Number(teamMax),
        submissionLink: submissionLink.trim() || undefined,
        targetDepartment: department,
        targetYearTerm: yearTerm || undefined,
      });
      toast.success('Project proposed. The course teacher has been asked to approve it.');
      onProposed(created);
      setTitle('');
      setSubmissionLink('');
    } catch (err) {
      toast.error(errorMessage(err, 'Could not propose the project'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} aria-label="Propose a project" className="grid gap-2 rounded-xl border border-slate-800 bg-slate-900/60 p-4 sm:grid-cols-2 lg:grid-cols-4">
      <select aria-label="For Year-Term" value={yearTerm} onChange={(e) => setYearTerm(e.target.value)} className={inputClass}>
        <option value="">Course&apos;s own Year-Term</option>
        {YEAR_TERM_OPTIONS.map((o) => <option key={o.code} value={o.code}>For {o.label}</option>)}
      </select>
      <select aria-label="Course" value={courseId} onChange={(e) => setCourseId(e.target.value)} className={cn(inputClass, 'lg:col-span-2')}>
        <option value="">Choose a course (any department)</option>
        {orderedCourses.map((c) => (
          <option key={c.id} value={c.id}>{c.courseCode} · {c.courseTitle} ({c.department}{c.yearTerm ? ` ${c.yearTerm}` : ''})</option>
        ))}
      </select>
      <select aria-label="Approving teacher" value={teacherId} onChange={(e) => setTeacherId(e.target.value)} className={inputClass}>
        <option value="">Approving teacher</option>
        {teachers.map((t, i) => <option key={`${t.id}-${i}`} value={t.id}>{t.displayName}{t.department ? ` (${t.department})` : ''}</option>)}
      </select>
      <input aria-label="Project title" value={title} maxLength={150} onChange={(e) => setTitle(e.target.value)} placeholder="Project title" className={cn(inputClass, 'sm:col-span-2')} />
      <input aria-label="Due date" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} className={cn(inputClass, '[color-scheme:dark] tabular-nums')} />
      <input aria-label="Demo room" value={room} maxLength={100} onChange={(e) => setRoom(e.target.value)} placeholder="Demo room (optional)" className={inputClass} />
      <select
        aria-label="Target department"
        value={department}
        disabled={crOnly}
        title={crOnly ? 'CRs post for their own department' : undefined}
        onChange={(e) => setDepartment(e.target.value)}
        className={cn(inputClass, 'disabled:opacity-70')}
      >
        {KUET_DEPARTMENTS.map((d) => <option key={d} value={d}>{d} students</option>)}
      </select>
      <div className="flex items-center gap-2">
        <input aria-label="Minimum team size" type="number" min={1} max={20} value={teamMin} onChange={(e) => setTeamMin(e.target.value)} className={cn(inputClass, 'w-20 tabular-nums')} />
        <span className="text-xs text-slate-500">to</span>
        <input aria-label="Maximum team size" type="number" min={1} max={20} value={teamMax} onChange={(e) => setTeamMax(e.target.value)} className={cn(inputClass, 'w-20 tabular-nums')} />
        <span className="text-xs text-slate-500">per team</span>
      </div>
      <input aria-label="Submission link" type="url" value={submissionLink} maxLength={500} onChange={(e) => setSubmissionLink(e.target.value)} placeholder="https:// submission form (optional)" className={cn(inputClass, 'sm:col-span-2 lg:col-span-1')} />
      <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-4">
        <button
          type="submit"
          disabled={saving || !courseId || !teacherId || !title.trim()}
          className="inline-flex min-w-[9rem] items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-medium text-white hover:bg-emerald-500 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />}
          Propose project
        </button>
        {crossDept && (
          <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-200">
            Cross-Dept: {selectedCourse?.department} course for {department} students
          </span>
        )}
      </div>
    </form>
  );
}
