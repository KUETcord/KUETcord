import { useEffect, useState, type FormEvent } from 'react';
import { FilePlus2, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { errorMessage } from '../../hooks/useCollabSource';
import { cn } from '../../lib/format';
import { isSafeHttpUrl } from '../../lib/coursework/courseworkRules';
import type { CourseworkSource } from '../../lib/coursework/courseworkSource';
import { KUET_DEPARTMENTS, YEAR_TERM_OPTIONS } from '../../lib/yearTerm';
import { COURSEWORK_COPY, type CourseworkItem, type CourseworkType } from '../../types/coursework';
import type { CourseOffering, TeacherSummary, UserSummary } from '../../types/domain';

interface Props {
  workType: CourseworkType;
  source: CourseworkSource;
  user: UserSummary;
  /** A CR without a staff role: the target department is locked to their own. */
  crOnly: boolean;
  onProposed: (item: CourseworkItem) => void;
}

const inputClass =
  'min-w-0 rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500/50 focus:outline-none';

function defaultDue(workType: CourseworkType): string {
  const d = new Date(Date.now() + 7 * 86_400_000);
  if (workType === 'PRESENTATION') d.setHours(10, 0, 0, 0);
  else d.setHours(23, 59, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Propose an assignment or presentation for teacher approval: course from any department (courses of the
 * chosen Year-Term first), the approving teacher, the target batch, the deadline or slot, room and links.
 */
export function ProposeCourseworkForm({ workType, source, user, crOnly, onProposed }: Props) {
  const copy = COURSEWORK_COPY[workType];
  const [yearTerm, setYearTerm] = useState(user.yearTerm ?? '');
  const [courses, setCourses] = useState<CourseOffering[]>([]);
  const [teachers, setTeachers] = useState<TeacherSummary[]>([]);
  const [courseId, setCourseId] = useState('');
  const [teacherId, setTeacherId] = useState('');
  const [title, setTitle] = useState('');
  const [due, setDue] = useState(() => defaultDue(workType));
  const [room, setRoom] = useState('');
  const [department, setDepartment] = useState((user.department ?? 'CSE').toUpperCase());
  const [submissionLink, setSubmissionLink] = useState('');
  const [submittedListLink, setSubmittedListLink] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    source.courses().then(setCourses).catch(() => setCourses([]));
    source.teachers().then(setTeachers).catch(() => setTeachers([]));
  }, [source]);

  const orderedCourses = [...courses].sort((a, b) =>
    Number((b.yearTerm ?? '') === yearTerm) - Number((a.yearTerm ?? '') === yearTerm) || a.courseCode.localeCompare(b.courseCode));
  const selectedCourse = courses.find((c) => String(c.id) === courseId);
  const crossDept = selectedCourse && selectedCourse.department.toUpperCase() !== department;
  const badLink = [submissionLink, submittedListLink].some((l) => l.trim() !== '' && !isSafeHttpUrl(l.trim()));
  const ready = Boolean(courseId && teacherId && title.trim()) && !badLink;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready) return;
    setSaving(true);
    try {
      const created = await source.propose({
        workType,
        courseOfferingId: Number(courseId),
        teacherId: Number(teacherId),
        title: title.trim(),
        dueAt: new Date(due).toISOString(),
        locationOrRoom: room.trim() || undefined,
        submissionLink: submissionLink.trim() || undefined,
        submittedListLink: submittedListLink.trim() || undefined,
        targetDepartment: department,
        targetYearTerm: yearTerm || undefined,
      });
      toast.success(`${COURSEWORK_COPY[workType].hub.split(' ')[0]} proposed. The course teacher has been asked to approve it.`);
      onProposed(created);
      setTitle('');
      setSubmissionLink('');
      setSubmittedListLink('');
    } catch (err) {
      toast.error(errorMessage(err, `Could not propose the ${copy.noun}`));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} aria-label={`Propose ${copy.noun === 'assignment' ? 'an' : 'a'} ${copy.noun}`}
      className="grid gap-2 rounded-xl border border-slate-800 bg-slate-900/60 p-4 sm:grid-cols-2 lg:grid-cols-4">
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
      <input aria-label={`${copy.noun} title`} value={title} maxLength={150} onChange={(e) => setTitle(e.target.value)}
        placeholder={workType === 'PRESENTATION' ? 'Presentation topic' : 'Assignment title'} className={cn(inputClass, 'sm:col-span-2')} />
      <input aria-label={workType === 'PRESENTATION' ? 'Presentation time' : 'Due date'} type="datetime-local" value={due}
        onChange={(e) => setDue(e.target.value)} className={cn(inputClass, '[color-scheme:dark] tabular-nums')} />
      <input aria-label={copy.roomLabel} value={room} maxLength={100} onChange={(e) => setRoom(e.target.value)} placeholder={copy.roomPlaceholder} className={inputClass} />
      <select aria-label="Target department" value={department} disabled={crOnly}
        title={crOnly ? 'CRs post for their own department' : undefined}
        onChange={(e) => setDepartment(e.target.value)} className={cn(inputClass, 'disabled:opacity-70')}>
        {KUET_DEPARTMENTS.map((d) => <option key={d} value={d}>{d} students</option>)}
      </select>
      <input aria-label="Submission link" type="url" value={submissionLink} maxLength={500} onChange={(e) => setSubmissionLink(e.target.value)}
        placeholder="https:// submission form (optional)" className={inputClass} />
      <input aria-label="Submitted list link" type="url" value={submittedListLink} maxLength={500} onChange={(e) => setSubmittedListLink(e.target.value)}
        placeholder="https:// submitted list (optional)" className={cn(inputClass, 'sm:col-span-2')} />
      <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-4">
        <button type="submit" disabled={saving || !ready}
          className="inline-flex min-w-[10rem] items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-medium text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50">
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />}
          Propose {copy.noun}
        </button>
        {badLink && <span role="alert" className="text-[11px] text-rose-300">Links must start with http:// or https://</span>}
        {crossDept && (
          <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-200">
            Cross-Dept: {selectedCourse?.department} course for {department} students
          </span>
        )}
      </div>
    </form>
  );
}
