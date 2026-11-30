import { ApiError } from '../api';
import { buildCourseworkSeed, type DemoCourseworkSeed } from '../../fixtures/courseworkFixtures';
import { DEMO_COURSES, DEMO_TEACHERS } from '../../fixtures/ctHubFixtures';
import type { UserSummary } from '../../types/domain';
import { COURSEWORK_COPY, type CourseworkAction, type CourseworkItem, type CourseworkStatus } from '../../types/coursework';
import type { CourseworkSource } from './courseworkSource';
import { canTransition, courseworkRoles, isSafeHttpUrl, mayManage, mayVerify } from './courseworkRules';

/** Same message Spring's GlobalExceptionHandler sends with a 409 for a stale version. */
export const COURSEWORK_CONFLICT_MESSAGE = 'Resource was modified by another concurrent action. Please reload.';

let sharedStore: DemoCourseworkSeed | null = null;
function store(): DemoCourseworkSeed {
  if (!sharedStore) sharedStore = buildCourseworkSeed();
  return sharedStore;
}

/** Test hook: start every test from the same seed. */
export function resetDemoCourseworkStore(nowMs?: number) {
  sharedStore = buildCourseworkSeed(nowMs);
}

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/**
 * In-memory CourseworkSource for preview mode, enforcing the server's rules: roles, the CR own-department rule
 * (403), mandatory expectedVersion (409 when stale), the lifecycle table (409), http(s)-only links and
 * target-batch filtering (never by the course's department). Both hubs share one store, filtered by type.
 */
export function createDemoCourseworkSource(viewer: UserSummary): CourseworkSource {
  const db = store();
  const roles = courseworkRoles(viewer);
  const me = { id: viewer.id, displayName: viewer.displayName };

  const requireItem = (id: number) => {
    const found = db.items.find((i) => i.id === id);
    if (!found) throw new ApiError(404, 'Assignment or presentation not found');
    return found;
  };
  const requireVersion = (i: CourseworkItem, expected: number) => {
    if (i.version !== expected) throw new ApiError(409, COURSEWORK_CONFLICT_MESSAGE);
  };
  const requireTransition = (i: CourseworkItem, action: Exclude<CourseworkAction, 'PROPOSED'>) => {
    if (!canTransition(i.status, action)) {
      const noun = COURSEWORK_COPY[i.workType].noun;
      throw new ApiError(409, i.status === 'CANCELLED'
        ? `This ${noun} was cancelled; it cannot be changed`
        : `A ${i.status} ${noun} cannot be ${action === 'VERIFIED' ? 'approved again' : 'changed that way'}`);
    }
  };
  const requireManage = (i: CourseworkItem) => {
    if (!mayManage(viewer, i)) {
      const noun = COURSEWORK_COPY[i.workType].noun;
      throw new ApiError(403, roles.crOnly
        ? `CRs can only post ${noun} changes for their own department (${viewer.department ?? '?'})`
        : `Only CRs, the course teacher or moderators can change this ${noun}`);
    }
  };
  const requireLinks = (...links: (string | undefined)[]) => {
    for (const link of links) {
      if (link && link.trim() && !isSafeHttpUrl(link.trim())) throw new ApiError(400, 'Links must be valid http(s) links');
    }
  };
  const log = (i: CourseworkItem, action: CourseworkAction, previous: CourseworkStatus | null, previousDue: string | null, reason: string) => {
    if (!db.history.has(i.id)) db.history.set(i.id, []);
    const nextId = [...db.history.values()].flat().reduce((m, h) => Math.max(m, h.id), 0) + 1;
    db.history.get(i.id)!.unshift({
      id: nextId, action, previousStatus: previous, newStatus: i.status, previousDueAt: previousDue, newDueAt: i.dueAt,
      reason, changedBy: me, changedAt: new Date().toISOString(),
    });
  };
  const bump = (i: CourseworkItem) => {
    i.version += 1;
    i.updatedAt = new Date().toISOString();
  };

  return {
    async list(query) {
      const dept = query.department?.trim().toUpperCase();
      return clone(db.items
        .filter((i) => i.workType === query.type)
        .filter((i) => !dept || i.targetDepartment === dept)
        .filter((i) => !query.yearTerm || i.targetYearTerm === query.yearTerm)
        .filter((i) => !query.batch || !i.targetBatch || i.targetBatch.toLowerCase() === query.batch.toLowerCase())
        .filter((i) => !query.courseId || i.courseOfferingId === query.courseId)
        .filter((i) => !query.status || i.status === query.status)
        .sort((a, b) => a.dueAt.localeCompare(b.dueAt) || a.id - b.id));
    },

    async detail(id) {
      const i = requireItem(id);
      return clone({ item: i, history: db.history.get(id) ?? [] });
    },

    async propose(payload) {
      if (!roles.canPropose) throw new ApiError(403, 'Access denied');
      const course = DEMO_COURSES.find((c) => c.id === payload.courseOfferingId);
      if (!course) throw new ApiError(404, 'Course offering not found');
      const teacher = DEMO_TEACHERS.find((t) => t.id === payload.teacherId);
      if (!teacher) throw new ApiError(400, 'Selected user is not an active KUET course teacher');
      if (!payload.title.trim()) throw new ApiError(400, 'Title is required');
      if (!(new Date(payload.dueAt).getTime() > Date.now())) throw new ApiError(400, 'The due date must be in the future');
      requireLinks(payload.submissionLink, payload.submittedListLink);
      const target = (payload.targetDepartment?.trim() || (roles.crOnly ? viewer.department : null) || course.department).toUpperCase();
      if (roles.crOnly && target !== (viewer.department ?? '').toUpperCase()) {
        throw new ApiError(403, `CRs can only post ${COURSEWORK_COPY[payload.workType].plural} for their own department (${viewer.department ?? '?'})`);
      }
      const now = new Date().toISOString();
      const created: CourseworkItem = {
        id: db.items.reduce((m, i) => Math.max(m, i.id), 0) + 1,
        workType: payload.workType,
        courseOfferingId: course.id,
        courseCode: course.courseCode,
        courseTitle: course.courseTitle,
        courseDepartment: course.department,
        title: payload.title.trim(),
        description: payload.description?.trim() || null,
        dueAt: new Date(payload.dueAt).toISOString(),
        locationOrRoom: payload.locationOrRoom?.trim() || null,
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
        version: 0,
        createdAt: now,
        updatedAt: now,
      };
      db.items.push(created);
      log(created, 'PROPOSED', null, null, `Proposed by ${viewer.displayName} for approval by ${teacher.displayName}`);
      return clone(created);
    },

    async verify(id, expectedVersion, note) {
      const i = requireItem(id);
      requireVersion(i, expectedVersion);
      if (!mayVerify(viewer, i)) throw new ApiError(403, `Only the assigned course teacher can approve this ${COURSEWORK_COPY[i.workType].noun}`);
      requireTransition(i, 'VERIFIED');
      const previous = i.status;
      i.status = 'VERIFIED';
      i.verifiedBy = me;
      bump(i);
      log(i, 'VERIFIED', previous, i.dueAt, note?.trim() || 'Approved by the course teacher');
      return clone(i);
    },

    async reschedule(id, payload) {
      const i = requireItem(id);
      requireVersion(i, payload.expectedVersion);
      requireManage(i);
      requireTransition(i, 'RESCHEDULED');
      if (!payload.reason.trim()) throw new ApiError(400, 'A reason is required');
      if (!(new Date(payload.newDueAt).getTime() > Date.now())) throw new ApiError(400, 'The new due date must be in the future');
      const previous = i.status;
      const previousDue = i.dueAt;
      i.status = 'RESCHEDULED';
      i.dueAt = new Date(payload.newDueAt).toISOString();
      if (payload.locationOrRoom !== undefined) i.locationOrRoom = payload.locationOrRoom.trim() || null;
      bump(i);
      log(i, 'RESCHEDULED', previous, previousDue, payload.reason.trim());
      return clone(i);
    },

    async cancel(id, payload) {
      const i = requireItem(id);
      requireVersion(i, payload.expectedVersion);
      requireManage(i);
      requireTransition(i, 'CANCELLED');
      if (!payload.reason.trim()) throw new ApiError(400, 'A reason is required');
      const previous = i.status;
      i.status = 'CANCELLED';
      bump(i);
      log(i, 'CANCELLED', previous, i.dueAt, payload.reason.trim());
      return clone(i);
    },

    async updateLinks(id, payload) {
      const i = requireItem(id);
      requireVersion(i, payload.expectedVersion);
      requireManage(i);
      requireTransition(i, 'LINKS_UPDATED');
      requireLinks(payload.submissionLink, payload.submittedListLink);
      const changes: string[] = [];
      if (payload.submissionLink !== undefined) {
        i.submissionLink = payload.submissionLink.trim() || null;
        changes.push(i.submissionLink ? 'submission link posted' : 'submission link removed');
      }
      if (payload.submittedListLink !== undefined) {
        i.submittedListLink = payload.submittedListLink.trim() || null;
        changes.push(i.submittedListLink ? 'submitted list posted' : 'submitted list removed');
      }
      if (changes.length === 0) throw new ApiError(400, 'Nothing to update: send submissionLink and/or submittedListLink');
      bump(i);
      const summary = changes.join(', ');
      log(i, 'LINKS_UPDATED', i.status, i.dueAt, summary.charAt(0).toUpperCase() + summary.slice(1));
      return clone(i);
    },

    async courses() {
      return clone(DEMO_COURSES);
    },

    async teachers(q) {
      const needle = q?.trim().toLowerCase();
      return clone(DEMO_TEACHERS.filter((t) => !needle || t.displayName.toLowerCase().includes(needle)));
    },
  };
}
