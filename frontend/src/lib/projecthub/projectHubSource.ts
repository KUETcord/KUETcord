import { ctHubApi, request } from '../api';
import type { CourseOffering, TeacherSummary } from '../../types/domain';
import type {
  AcademicProject,
  ProjectDetail,
  ProjectQuery,
  ProposeProjectPayload,
  UpdateProjectLinksPayload,
} from '../../types/projectHub';

/**
 * Everything the Project Hub page needs. Like CollabSource and StudySource, the page depends only on this
 * interface, so it runs against Spring (signed in) or the preview store with the same rules.
 * Failures are ApiError: 403 (role or CR own-department rule), 409 (stale version or illegal transition).
 */
export interface ProjectHubSource {
  list(query: ProjectQuery): Promise<AcademicProject[]>;
  detail(id: number): Promise<ProjectDetail>;
  propose(payload: ProposeProjectPayload): Promise<AcademicProject>;
  verify(id: number, expectedVersion: number, note?: string): Promise<AcademicProject>;
  reschedule(id: number, payload: { newDueAt: string; reason: string; demoRoom?: string; expectedVersion: number }): Promise<AcademicProject>;
  cancel(id: number, payload: { reason: string; expectedVersion: number }): Promise<AcademicProject>;
  updateLinks(id: number, payload: UpdateProjectLinksPayload): Promise<AcademicProject>;
  courses(yearTerm?: string): Promise<CourseOffering[]>;
  teachers(q?: string): Promise<TeacherSummary[]>;
}

function json(body: unknown): RequestInit {
  return { body: JSON.stringify(body) };
}

export const liveProjectHubSource: ProjectHubSource = {
  list(query) {
    const qs = new URLSearchParams();
    if (query.department) qs.set('department', query.department);
    if (query.yearTerm) qs.set('yearTerm', query.yearTerm);
    if (query.batch) qs.set('batch', query.batch);
    if (query.courseId) qs.set('courseId', String(query.courseId));
    if (query.status) qs.set('status', query.status);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<AcademicProject[]>(`/course-projects${suffix}`);
  },
  detail: (id) => request<ProjectDetail>(`/course-projects/${id}`),
  propose: (payload) => request<AcademicProject>('/course-projects', { method: 'POST', ...json(payload) }),
  verify: (id, expectedVersion, note) =>
    request<AcademicProject>(`/course-projects/${id}/verify`, { method: 'POST', ...json({ expectedVersion, note }) }),
  reschedule: (id, payload) =>
    request<AcademicProject>(`/course-projects/${id}/reschedule`, { method: 'POST', ...json(payload) }),
  cancel: (id, payload) => request<AcademicProject>(`/course-projects/${id}/cancel`, { method: 'POST', ...json(payload) }),
  updateLinks: (id, payload) =>
    request<AcademicProject>(`/course-projects/${id}/links`, { method: 'PATCH', ...json(payload) }),
  // Any department's course may be chosen (cross-department projects); the Year-Term narrows the list.
  courses: (yearTerm) => ctHubApi.listCourses(yearTerm ? { yearTerm } : undefined),
  teachers: (q) => ctHubApi.searchTeachers(q),
};
