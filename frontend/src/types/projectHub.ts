import type { UserRef } from './collab';

/** Mirrors com.kuetcord.projecthub DTOs (Member C, Phase 7). */

export type ProjectStatus = 'UNVERIFIED' | 'VERIFIED' | 'RESCHEDULED' | 'CANCELLED';
export type ProjectAction = 'PROPOSED' | 'VERIFIED' | 'RESCHEDULED' | 'CANCELLED' | 'LINKS_UPDATED';

export interface AcademicProject {
  id: number;
  courseOfferingId: number;
  courseCode: string;
  courseTitle: string;
  courseDepartment: string;
  title: string;
  description: string | null;
  dueAt: string;
  demoRoom: string | null;
  teamSizeMin: number;
  teamSizeMax: number;
  submissionLink: string | null;
  submittedListLink: string | null;
  /** The student batch's department; differs from courseDepartment for a cross-department project. */
  targetDepartment: string;
  targetYearTerm: string | null;
  targetBatch: string | null;
  crossDepartment: boolean;
  status: ProjectStatus;
  submittedBy: UserRef | null;
  assignedTeacher: UserRef | null;
  verifiedBy: UserRef | null;
  linkedPlaygroundId: number | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectHistoryEntry {
  id: number;
  action: ProjectAction;
  previousStatus: ProjectStatus | null;
  newStatus: ProjectStatus;
  previousDueAt: string | null;
  newDueAt: string | null;
  reason: string | null;
  changedBy: UserRef | null;
  changedAt: string;
}

export interface ProjectDetail {
  project: AcademicProject;
  linkedPlaygroundTitle: string | null;
  history: ProjectHistoryEntry[];
}

export interface ProjectQuery {
  department?: string;
  yearTerm?: string;
  batch?: string;
  courseId?: number;
  status?: ProjectStatus;
}

export interface ProposeProjectPayload {
  courseOfferingId: number;
  teacherId: number;
  title: string;
  description?: string;
  dueAt: string;
  demoRoom?: string;
  teamSizeMin?: number;
  teamSizeMax?: number;
  submissionLink?: string;
  submittedListLink?: string;
  targetDepartment?: string;
  targetYearTerm?: string;
  targetBatch?: string;
  linkedPlaygroundId?: number;
}

/** null/undefined = unchanged, '' = clear. */
export interface UpdateProjectLinksPayload {
  submissionLink?: string;
  submittedListLink?: string;
  linkedPlaygroundId?: number;
  unlinkPlayground?: boolean;
  expectedVersion: number;
}
