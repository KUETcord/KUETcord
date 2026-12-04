import type { UserRef } from './collab';

/** Mirrors com.kuetcord.coursework DTOs (Member B, Phase 7): Assignment Hub and Presentation Hub. */

export type CourseworkType = 'ASSIGNMENT' | 'PRESENTATION';
export type CourseworkStatus = 'UNVERIFIED' | 'VERIFIED' | 'RESCHEDULED' | 'CANCELLED';
export type CourseworkAction = 'PROPOSED' | 'VERIFIED' | 'RESCHEDULED' | 'CANCELLED' | 'LINKS_UPDATED';

export interface CourseworkItem {
  id: number;
  workType: CourseworkType;
  courseOfferingId: number;
  courseCode: string;
  courseTitle: string;
  courseDepartment: string;
  title: string;
  description: string | null;
  dueAt: string;
  locationOrRoom: string | null;
  submissionLink: string | null;
  submittedListLink: string | null;
  /** The student batch's department; differs from courseDepartment for cross-department work. */
  targetDepartment: string;
  targetYearTerm: string | null;
  targetBatch: string | null;
  crossDepartment: boolean;
  status: CourseworkStatus;
  submittedBy: UserRef | null;
  assignedTeacher: UserRef | null;
  verifiedBy: UserRef | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface CourseworkHistoryEntry {
  id: number;
  action: CourseworkAction;
  previousStatus: CourseworkStatus | null;
  newStatus: CourseworkStatus;
  previousDueAt: string | null;
  newDueAt: string | null;
  reason: string | null;
  changedBy: UserRef | null;
  changedAt: string;
}

export interface CourseworkDetail {
  item: CourseworkItem;
  history: CourseworkHistoryEntry[];
}

export interface CourseworkQuery {
  type: CourseworkType;
  department?: string;
  yearTerm?: string;
  batch?: string;
  courseId?: number;
  status?: CourseworkStatus;
}

export interface ProposeCourseworkPayload {
  workType: CourseworkType;
  courseOfferingId: number;
  teacherId: number;
  title: string;
  description?: string;
  dueAt: string;
  locationOrRoom?: string;
  submissionLink?: string;
  submittedListLink?: string;
  targetDepartment?: string;
  targetYearTerm?: string;
  targetBatch?: string;
}

/** undefined = unchanged, '' = clear. */
export interface UpdateCourseworkLinksPayload {
  submissionLink?: string;
  submittedListLink?: string;
  expectedVersion: number;
}

/** Wording that differs between the two hubs; everything else is shared. */
export const COURSEWORK_COPY: Record<CourseworkType, {
  hub: string;
  noun: string;
  plural: string;
  submit: string;
  roomLabel: string;
  roomPlaceholder: string;
  intro: string;
}> = {
  ASSIGNMENT: {
    hub: 'Assignment Hub',
    noun: 'assignment',
    plural: 'assignments',
    submit: 'Submit Work',
    roomLabel: 'Submission place',
    roomPlaceholder: 'Where to hand in (optional), e.g. Lab 3',
    intro: 'Course assignments for your batch: deadlines, submission forms and who already submitted.',
  },
  PRESENTATION: {
    hub: 'Presentation Hub',
    noun: 'presentation',
    plural: 'presentations',
    submit: 'Submit Slides',
    roomLabel: 'Room',
    roomPlaceholder: 'Room or lab, e.g. Room 304',
    intro: 'Class presentations for your batch: time slots, rooms, slide submission and the presenter list.',
  },
};
