import type { AcademicProject, ProjectHistoryEntry } from '../types/projectHub';
import { DEMO_COURSES, DEMO_TEACHERS } from './ctHubFixtures';

const day = 24 * 60 * 60 * 1000;

/** 17:00 local time `days` from now: project demos and submissions close at the end of the day. */
function dueIn(nowMs: number, days: number): string {
  const date = new Date(nowMs + days * day);
  date.setHours(17, 0, 0, 0);
  return date.toISOString();
}

const ref = (id: number, displayName: string) => ({ id, displayName });
const KARIM = ref(2, 'Karim Rahman');
const HASAN = ref(10, 'Prof. Dr. Hasan Mahmud');
const RAFIQUL = ref(12, 'Prof. Dr. Rafiqul Islam');

export interface DemoProjectSeed {
  projects: AcademicProject[];
  history: Map<number, ProjectHistoryEntry[]>;
}

function course(id: number) {
  const found = DEMO_COURSES.find((c) => c.id === id);
  if (!found) throw new Error(`demo course ${id} missing`);
  return found;
}

function project(nowMs: number, fields: Partial<AcademicProject> & Pick<AcademicProject, 'id' | 'courseOfferingId' | 'title'>,
  dueDays: number): AcademicProject {
  const c = course(fields.courseOfferingId);
  const created = new Date(nowMs - 6 * day).toISOString();
  return {
    courseCode: c.courseCode,
    courseTitle: c.courseTitle,
    courseDepartment: c.department,
    description: null,
    dueAt: dueIn(nowMs, dueDays),
    demoRoom: null,
    teamSizeMin: 2,
    teamSizeMax: 4,
    submissionLink: null,
    submittedListLink: null,
    targetDepartment: 'CSE',
    targetYearTerm: c.yearTerm ?? null,
    targetBatch: null,
    crossDepartment: c.department !== 'CSE',
    status: 'UNVERIFIED',
    submittedBy: KARIM,
    assignedTeacher: HASAN,
    verifiedBy: null,
    linkedPlaygroundId: null,
    version: 0,
    createdAt: created,
    updatedAt: created,
    ...fields,
  };
}

/**
 * Preview Project Hub, relative to `nowMs`. The CR (Karim, CSE 3-2) sees three projects for his batch,
 * including a cross-department EEE 3110 one; "All Terms" adds a CSE 2-1 project. Course and teacher ids
 * reuse the CT Hub demo catalog, and project 1 links the demo Kanban playground.
 */
export function buildProjectSeed(nowMs: number = Date.now()): DemoProjectSeed {
  if (!DEMO_TEACHERS.some((t) => t.id === 12)) throw new Error('demo teacher 12 missing');
  const projects: AcademicProject[] = [
    project(nowMs, {
      id: 1, courseOfferingId: 101, title: 'Campus Workflow System (Design Patterns showcase)',
      description: 'Apply Strategy, Observer and State patterns to a real campus workflow; live demo with Q&A.',
      demoRoom: 'Software Lab 2', teamSizeMin: 3, teamSizeMax: 5, status: 'VERIFIED', verifiedBy: HASAN, version: 1,
      submissionLink: 'https://forms.gle/kuet-cse3201-project', submittedListLink: 'https://docs.google.com/spreadsheets/d/kuet-cse3201',
      targetYearTerm: '3-2', linkedPlaygroundId: 1,
    }, 12),
    project(nowMs, {
      id: 2, courseOfferingId: 102, title: 'Shortest-path visualizer', status: 'UNVERIFIED',
      description: 'Animate Dijkstra, Bellman-Ford and A* on user-drawn graphs.', demoRoom: 'Room 302', targetYearTerm: '3-2',
    }, 5),
    project(nowMs, {
      id: 3, courseOfferingId: 103, title: 'FIR filter design on a microcontroller', status: 'RESCHEDULED',
      description: 'EEE sessional taken by CSE 3-2 students.', assignedTeacher: RAFIQUL, version: 2,
      targetYearTerm: '3-2', demoRoom: 'EEE Lab 1',
    }, 9),
    project(nowMs, {
      id: 4, courseOfferingId: 102, title: 'Data structures mini project', status: 'VERIFIED', verifiedBy: HASAN, version: 1,
      targetYearTerm: '2-1', courseTitle: course(102).courseTitle,
    }, 20),
  ];

  const at = (daysAgo: number) => new Date(nowMs - daysAgo * day).toISOString();
  const history = new Map<number, ProjectHistoryEntry[]>([
    [1, [
      { id: 2, action: 'VERIFIED', previousStatus: 'UNVERIFIED', newStatus: 'VERIFIED', previousDueAt: dueIn(nowMs, 12), newDueAt: dueIn(nowMs, 12), reason: 'Scope approved', changedBy: HASAN, changedAt: at(4) },
      { id: 1, action: 'PROPOSED', previousStatus: null, newStatus: 'UNVERIFIED', previousDueAt: null, newDueAt: dueIn(nowMs, 12), reason: 'Proposed by Karim Rahman for approval by Prof. Dr. Hasan Mahmud', changedBy: KARIM, changedAt: at(6) },
    ]],
    [2, [{ id: 3, action: 'PROPOSED', previousStatus: null, newStatus: 'UNVERIFIED', previousDueAt: null, newDueAt: dueIn(nowMs, 5), reason: 'Proposed by Karim Rahman for approval by Prof. Dr. Hasan Mahmud', changedBy: KARIM, changedAt: at(2) }]],
    [3, [
      { id: 5, action: 'RESCHEDULED', previousStatus: 'VERIFIED', newStatus: 'RESCHEDULED', previousDueAt: dueIn(nowMs, 3), newDueAt: dueIn(nowMs, 9), reason: 'Oscilloscopes out for calibration', changedBy: RAFIQUL, changedAt: at(1) },
      { id: 4, action: 'PROPOSED', previousStatus: null, newStatus: 'UNVERIFIED', previousDueAt: null, newDueAt: dueIn(nowMs, 3), reason: 'Proposed by Karim Rahman for approval by Prof. Dr. Rafiqul Islam', changedBy: KARIM, changedAt: at(8) },
    ]],
    [4, []],
  ]);
  return { projects, history };
}
