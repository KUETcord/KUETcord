import { ctHubApi, request } from '../api';
import type { CourseOffering, TeacherSummary } from '../../types/domain';
import type {
  CourseworkDetail,
  CourseworkItem,
  CourseworkQuery,
  ProposeCourseworkPayload,
  UpdateCourseworkLinksPayload,
} from '../../types/coursework';

/**
 * Everything the Assignment and Presentation hubs need. The view depends only on this interface, so it runs
 * against Spring (signed in) or the preview store with the same rules. Failures are ApiError:
 * 403 (role or CR own-department rule), 409 (stale version or illegal transition).
 */
export interface CourseworkSource {
  list(query: CourseworkQuery): Promise<CourseworkItem[]>;
  detail(id: number): Promise<CourseworkDetail>;
  propose(payload: ProposeCourseworkPayload): Promise<CourseworkItem>;
  verify(id: number, expectedVersion: number, note?: string): Promise<CourseworkItem>;
  reschedule(id: number, payload: { newDueAt: string; reason: string; locationOrRoom?: string; expectedVersion: number }): Promise<CourseworkItem>;
  cancel(id: number, payload: { reason: string; expectedVersion: number }): Promise<CourseworkItem>;
  updateLinks(id: number, payload: UpdateCourseworkLinksPayload): Promise<CourseworkItem>;
  courses(): Promise<CourseOffering[]>;
  teachers(q?: string): Promise<TeacherSummary[]>;
}

const json = (body: unknown): RequestInit => ({ body: JSON.stringify(body) });

export const liveCourseworkSource: CourseworkSource = {
  list(query) {
    const qs = new URLSearchParams({ type: query.type });
    if (query.department) qs.set('department', query.department);
    if (query.yearTerm) qs.set('yearTerm', query.yearTerm);
    if (query.batch) qs.set('batch', query.batch);
    if (query.courseId) qs.set('courseId', String(query.courseId));
    if (query.status) qs.set('status', query.status);
    return request<CourseworkItem[]>(`/coursework?${qs.toString()}`);
  },
  detail: (id) => request<CourseworkDetail>(`/coursework/${id}`),
  propose: (payload) => request<CourseworkItem>('/coursework', { method: 'POST', ...json(payload) }),
  verify: (id, expectedVersion, note) =>
    request<CourseworkItem>(`/coursework/${id}/verify`, { method: 'POST', ...json({ expectedVersion, note }) }),
  reschedule: (id, payload) => request<CourseworkItem>(`/coursework/${id}/reschedule`, { method: 'POST', ...json(payload) }),
  cancel: (id, payload) => request<CourseworkItem>(`/coursework/${id}/cancel`, { method: 'POST', ...json(payload) }),
  updateLinks: (id, payload) => request<CourseworkItem>(`/coursework/${id}/links`, { method: 'PATCH', ...json(payload) }),
  // Any department's course may be chosen (cross-department work).
  courses: () => ctHubApi.listCourses(),
  teachers: (q) => ctHubApi.searchTeachers(q),
};
