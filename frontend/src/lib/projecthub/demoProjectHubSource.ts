import { ApiError } from '../api';
import { buildProjectSeed, type DemoProjectSeed } from '../../fixtures/projectHubFixtures';
import { DEMO_COURSES, DEMO_TEACHERS } from '../../fixtures/ctHubFixtures';
import type { UserSummary } from '../../types/domain';
import type { AcademicProject, ProjectAction, ProjectStatus } from '../../types/projectHub';
import type { ProjectHubSource } from './projectHubSource';
import { canTransition, mayManageProject, mayVerifyProject, projectRoles } from './projectRules';


/** Same message Spring's GlobalExceptionHandler sends with a 409 for a stale version. */
export const PROJECT_CONFLICT_MESSAGE = 'Resource was modified by another concurrent action. Please reload.';

let sharedStore: DemoProjectSeed | null = null;
function store(): DemoProjectSeed {
  if (!sharedStore) sharedStore = buildProjectSeed();
  return sharedStore;
}

/** Test hook: start every test from the same seed. */
export function resetDemoProjectStore(nowMs?: number) {
  sharedStore = buildProjectSeed(nowMs);
}

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const URL_PATTERN = /^https?:\/\/[^\s/$.?#][^\s]*$/;

/**
 * In-memory ProjectHubSource for preview mode, enforcing the server's rules: roles, the CR own-department
 * rule (403), mandatory expectedVersion (409 when stale), the lifecycle table (409), http(s) links and
 * target-batch filtering (never by the course's department).
 */
export function createDemoProjectHubSource(viewer: UserSummary): ProjectHubSource {
  const db = store();
  const roles = projectRoles(viewer);
  const me = { id: viewer.id, displayName: viewer.displayName };

  const requireProject = (id: number) => {
    const found = db.projects.find((p) => p.id === id);
    if (!found) throw new ApiError(404, 'Project not found');
    return found;
  };
  const requireVersion = (p: AcademicProject, expected: number) => {
    if (p.version !== expected) throw new ApiError(409, PROJECT_CONFLICT_MESSAGE);
  };
  const requireTransition = (p: AcademicProject, action: Exclude<ProjectAction, 'PROPOSED'>) => {
    if (!canTransition(p.status, action)) {
      throw new ApiError(409, p.status === 'CANCELLED'
        ? 'This project was cancelled; it cannot be changed'
        : `A ${p.status} project cannot be ${action === 'VERIFIED' ? 'approved again' : 'changed that way'}`);
    }
  };
  const requireManage = (p: AcademicProject) => {
    if (!mayManageProject(viewer, p)) {
      throw new ApiError(403, roles.crOnly
        ? `CRs can only post project changes for their own department (${viewer.department ?? '?'})`
        : 'Only CRs, the course teacher or moderators can change this project');
    }
  };
  const log = (p: AcademicProject, action: ProjectAction, previous: ProjectStatus | null, previousDue: string | null, reason: string) => {
    if (!db.history.has(p.id)) db.history.set(p.id, []);
    const all = [...db.history.values()].flat();
    db.history.get(p.id)!.unshift({
      id: all.reduce((m, h) => Math.max(m, h.id), 0) + 1,
      action, previousStatus: previous, newStatus: p.status, previousDueAt: previousDue, newDueAt: p.dueAt,
      reason, changedBy: me, changedAt: new Date().toISOString(),
    });
  };
  const bump = (p: AcademicProject) => {
    p.version += 1;
    p.updatedAt = new Date().toISOString();
  };

  return {
    async list(query) {
      const dept = query.department?.trim().toUpperCase();
      return clone(db.projects
        .filter((p) => !dept || p.targetDepartment === dept)
        .filter((p) => !query.yearTerm || p.targetYearTerm === query.yearTerm)
        .filter((p) => !query.batch || !p.targetBatch || p.targetBatch.toLowerCase() === query.batch.toLowerCase())
        .filter((p) => !query.courseId || p.courseOfferingId === query.courseId)
        .filter((p) => !query.status || p.status === query.status)
        .sort((a, b) => a.dueAt.localeCompare(b.dueAt) || a.id - b.id));
    },

    async detail(id) {
      const p = requireProject(id);
      return clone({
        project: p,
        linkedPlaygroundTitle: p.linkedPlaygroundId === 1 ? 'Team KUETcord: Campus Workflow System' : null,
        history: db.history.get(id) ?? [],
      });
    },

    async propose(payload) {
      if (!roles.canPropose) throw new ApiError(403, 'Access denied');
      const course = DEMO_COURSES.find((c) => c.id === payload.courseOfferingId);
      if (!course) throw new ApiError(404, 'Course offering not found');
      const teacher = DEMO_TEACHERS.find((t) => t.id === payload.teacherId);
      if (!teacher) throw new ApiError(400, 'Selected user is not an active KUET course teacher');
      if (!payload.title.trim()) throw new ApiError(400, 'Title is required');
      if (!(new Date(payload.dueAt).getTime() > Date.now())) throw new ApiError(400, 'The due date must be in the future');
      for (const link of [payload.submissionLink, payload.submittedListLink]) {
        if (link && !URL_PATTERN.test(link)) throw new ApiError(400, 'Links must be valid http(s) links');
      }
      const target = (payload.targetDepartment?.trim()
        || (roles.crOnly ? viewer.department : null)
        || course.department).toUpperCase();
      if (roles.crOnly && target !== (viewer.department ?? '').toUpperCase()) {
        throw new ApiError(403, `CRs can only post projects for their own department (${viewer.department ?? '?'})`);
      }
      const now = new Date().toISOString();
      const created: AcademicProject = {
        id: db.projects.reduce((m, p) => Math.max(m, p.id), 0) + 1,
        courseOfferingId: course.id,
        courseCode: course.courseCode,
        courseTitle: course.courseTitle,
        courseDepartment: course.department,
        title: payload.title.trim(),
        description: payload.description?.trim() || null,
        dueAt: new Date(payload.dueAt).toISOString(),
        demoRoom: payload.demoRoom?.trim() || null,
        teamSizeMin: payload.teamSizeMin ?? 1,
        teamSizeMax: payload.teamSizeMax ?? 4,
        submissionLink: payload.submissionLink?.trim() || null,
        submittedListLink: payload.submittedListLink?.trim() || null,
        targetDepartment: target,
        targetYearTerm: payload.targetYearTerm || course.yearTerm || null,
        targetBatch: payload.targetBatch?.trim() || null,
        crossDepartment: course.department.toUpperCase() !== target,
        status: 'UNVERIFIED',
        submittedBy: me,
        assignedTeacher: { id: teacher.id, displayName: teacher.displayName },
        verifiedBy: null,
        linkedPlaygroundId: payload.linkedPlaygroundId ?? null,
        version: 0,
        createdAt: now,
        updatedAt: now,
      };
      db.projects.push(created);
      log(created, 'PROPOSED', null, null, `Proposed by ${viewer.displayName} for approval by ${teacher.displayName}`);
      return clone(created);
    },

    async verify(id, expectedVersion, note) {
      const p = requireProject(id);
      requireVersion(p, expectedVersion);
      if (!mayVerifyProject(viewer, p)) throw new ApiError(403, 'Only the assigned course teacher can approve this project');
      requireTransition(p, 'VERIFIED');
      const previous = p.status;
      p.status = 'VERIFIED';
      p.verifiedBy = me;
      bump(p);
      log(p, 'VERIFIED', previous, p.dueAt, note?.trim() || 'Approved by the course teacher');
      return clone(p);
    },

    async reschedule(id, payload) {
      const p = requireProject(id);
      requireVersion(p, payload.expectedVersion);
      requireManage(p);
      requireTransition(p, 'RESCHEDULED');
      if (!payload.reason.trim()) throw new ApiError(400, 'A reason is required');
      if (!(new Date(payload.newDueAt).getTime() > Date.now())) throw new ApiError(400, 'The new due date must be in the future');
      const previous = p.status;
      const previousDue = p.dueAt;
      p.status = 'RESCHEDULED';
      p.dueAt = new Date(payload.newDueAt).toISOString();
      if (payload.demoRoom !== undefined) p.demoRoom = payload.demoRoom.trim() || null;
      bump(p);
      log(p, 'RESCHEDULED', previous, previousDue, payload.reason.trim());
      return clone(p);
    },

    async cancel(id, payload) {
      const p = requireProject(id);
      requireVersion(p, payload.expectedVersion);
      requireManage(p);
      requireTransition(p, 'CANCELLED');
      if (!payload.reason.trim()) throw new ApiError(400, 'A reason is required');
      const previous = p.status;
      p.status = 'CANCELLED';
      bump(p);
      log(p, 'CANCELLED', previous, p.dueAt, payload.reason.trim());
      return clone(p);
    },

    async updateLinks(id, payload) {
      const p = requireProject(id);
      requireVersion(p, payload.expectedVersion);
      requireManage(p);
      requireTransition(p, 'LINKS_UPDATED');
      for (const link of [payload.submissionLink, payload.submittedListLink]) {
        if (link && !URL_PATTERN.test(link.trim())) throw new ApiError(400, 'Links must be valid http(s) links');
      }
      const changes: string[] = [];
      if (payload.submissionLink !== undefined) {
        p.submissionLink = payload.submissionLink.trim() || null;
        changes.push(p.submissionLink ? 'submission link posted' : 'submission link removed');
      }
      if (payload.submittedListLink !== undefined) {
        p.submittedListLink = payload.submittedListLink.trim() || null;
        changes.push(p.submittedListLink ? 'submitted list posted' : 'submitted list removed');
      }
      if (changes.length === 0) throw new ApiError(400, 'Nothing to update');
      bump(p);
      const summary = changes.join(', ');
      log(p, 'LINKS_UPDATED', p.status, p.dueAt, summary.charAt(0).toUpperCase() + summary.slice(1));
      return clone(p);
    },

    async courses(yearTerm) {
      return clone(DEMO_COURSES.filter((c) => !yearTerm || c.yearTerm === yearTerm));
    },

    async teachers(q) {
      const needle = q?.trim().toLowerCase();
      return clone(DEMO_TEACHERS.filter((t) => !needle || t.displayName.toLowerCase().includes(needle)));
    },
  };
}
