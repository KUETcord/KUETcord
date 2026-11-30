import type { CourseworkHistoryEntry, CourseworkItem } from '../types/coursework';
import { DEMO_COURSES } from './ctHubFixtures';

const day = 24 * 60 * 60 * 1000;

/** 23:59 local time `days` from now for assignments; presentations pass their own hour. */
function dueIn(nowMs: number, days: number, hour = 23, minute = 59): string {
  const date = new Date(nowMs + days * day);
  date.setHours(hour, minute, 0, 0);
  return date.toISOString();
}

const ref = (id: number, displayName: string) => ({ id, displayName });
const KARIM = ref(2, 'Karim Rahman');
const HASAN = ref(10, 'Prof. Dr. Hasan Mahmud');
const RAFIQUL = ref(12, 'Prof. Dr. Rafiqul Islam');

export interface DemoCourseworkSeed {
  items: CourseworkItem[];
  history: Map<number, CourseworkHistoryEntry[]>;
}

function course(id: number) {
  const found = DEMO_COURSES.find((c) => c.id === id);
  if (!found) throw new Error(`demo course ${id} missing`);
  return found;
}

function item(nowMs: number, fields: Partial<CourseworkItem> & Pick<CourseworkItem, 'id' | 'workType' | 'courseOfferingId' | 'title' | 'dueAt'>): CourseworkItem {
  const c = course(fields.courseOfferingId);
  const created = new Date(nowMs - 5 * day).toISOString();
  return {
    courseCode: c.courseCode,
    courseTitle: c.courseTitle,
    courseDepartment: c.department,
    description: null,
    locationOrRoom: null,
    submissionLink: null,
    submittedListLink: null,
    targetDepartment: 'CSE',
    targetYearTerm: '3-2',
    targetBatch: null,
    crossDepartment: c.department !== 'CSE',
    status: 'UNVERIFIED',
    submittedBy: KARIM,
    assignedTeacher: HASAN,
    verifiedBy: null,
    version: 0,
    createdAt: created,
    updatedAt: created,
    ...fields,
  };
}

/**
 * Preview data relative to `nowMs`. The CR (Karim, CSE 3-2) sees two assignments and two presentations for
 * his batch, including a cross-department EEE 3110 lab report; "All Terms" adds CSE 2-1 work. Course and
 * teacher ids reuse the CT Hub demo catalog.
 */
export function buildCourseworkSeed(nowMs: number = Date.now()): DemoCourseworkSeed {
  const items: CourseworkItem[] = [
    item(nowMs, {
      id: 1, workType: 'ASSIGNMENT', courseOfferingId: 101, title: 'Design Patterns case study report',
      description: 'Pick one KUETcord module and explain which GoF patterns it uses and why (max 6 pages).',
      dueAt: dueIn(nowMs, 4), status: 'VERIFIED', verifiedBy: HASAN, version: 1,
      submissionLink: 'https://classroom.google.com/c/kuet-cse3201', submittedListLink: 'https://docs.google.com/spreadsheets/d/kuet-cse3201-a1',
    }),
    item(nowMs, {
      id: 2, workType: 'ASSIGNMENT', courseOfferingId: 103, title: 'FIR filter frequency-response lab report',
      description: 'EEE sessional taken by CSE 3-2: attach MATLAB plots and the oscilloscope captures.',
      dueAt: dueIn(nowMs, 2), assignedTeacher: RAFIQUL, locationOrRoom: 'EEE Lab 1 drop box',
    }),
    item(nowMs, {
      id: 3, workType: 'ASSIGNMENT', courseOfferingId: 102, title: 'Graph algorithms problem set',
      dueAt: dueIn(nowMs, 9), targetYearTerm: '2-1', status: 'VERIFIED', verifiedBy: HASAN, version: 1,
    }),
    item(nowMs, {
      id: 4, workType: 'PRESENTATION', courseOfferingId: 101, title: 'Architecture pattern talk: Web-Queue-Worker in real chat systems',
      description: '10 minutes per team + 5 minutes Q&A. Upload slides before your slot.',
      dueAt: dueIn(nowMs, 6, 10, 0), locationOrRoom: 'Room 304', status: 'VERIFIED', verifiedBy: HASAN, version: 1,
      submissionLink: 'https://forms.gle/kuet-cse3201-slides',
    }),
    item(nowMs, {
      id: 5, workType: 'PRESENTATION', courseOfferingId: 102, title: 'Algorithm visualizer demo day',
      dueAt: dueIn(nowMs, 3, 14, 30), locationOrRoom: 'Gallery 2', status: 'RESCHEDULED', version: 2,
      submittedListLink: 'https://docs.google.com/spreadsheets/d/kuet-cse3103-slots',
    }),
  ];

  const at = (daysAgo: number) => new Date(nowMs - daysAgo * day).toISOString();
  const proposed = (entryId: number, teacher: { displayName: string }, due: string, daysAgo: number): CourseworkHistoryEntry => ({
    id: entryId, action: 'PROPOSED', previousStatus: null, newStatus: 'UNVERIFIED', previousDueAt: null, newDueAt: due,
    reason: `Proposed by Karim Rahman for approval by ${teacher.displayName}`, changedBy: KARIM, changedAt: at(daysAgo),
  });
  const history = new Map<number, CourseworkHistoryEntry[]>([
    [1, [
      { id: 2, action: 'VERIFIED', previousStatus: 'UNVERIFIED', newStatus: 'VERIFIED', previousDueAt: items[0].dueAt, newDueAt: items[0].dueAt, reason: 'Approved by the course teacher', changedBy: HASAN, changedAt: at(3) },
      proposed(1, HASAN, items[0].dueAt, 5),
    ]],
    [2, [proposed(3, RAFIQUL, items[1].dueAt, 1)]],
    [3, []],
    [4, [proposed(4, HASAN, items[3].dueAt, 4)]],
    [5, [
      { id: 6, action: 'RESCHEDULED', previousStatus: 'VERIFIED', newStatus: 'RESCHEDULED', previousDueAt: dueIn(nowMs, 1, 14, 30), newDueAt: items[4].dueAt, reason: 'Gallery booked for the club fair', changedBy: KARIM, changedAt: at(1) },
      proposed(5, HASAN, dueIn(nowMs, 1, 14, 30), 6),
    ]],
  ]);
  return { items, history };
}
