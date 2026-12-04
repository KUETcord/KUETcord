import type { UserSummary } from '../../types/domain';
import type { CourseworkAction, CourseworkItem, CourseworkStatus } from '../../types/coursework';

/**
 * Assignment and Presentation Hub rules shared by the page (which buttons to show) and the preview store
 * (what to refuse). They mirror the server: CourseworkLifecycle, AcademicActor and CourseworkService.
 */

const LIVE: CourseworkStatus[] = ['UNVERIFIED', 'VERIFIED', 'RESCHEDULED'];

const ALLOWED_FROM: Record<Exclude<CourseworkAction, 'PROPOSED'>, CourseworkStatus[]> = {
  VERIFIED: ['UNVERIFIED', 'RESCHEDULED'],
  RESCHEDULED: LIVE,
  CANCELLED: LIVE,
  LINKS_UPDATED: LIVE,
};

export function canTransition(status: CourseworkStatus, action: Exclude<CourseworkAction, 'PROPOSED'>): boolean {
  return ALLOWED_FROM[action].includes(status);
}

type Viewer = Pick<UserSummary, 'id' | 'roles' | 'department'> | null;

export function courseworkRoles(user: Viewer) {
  const roles = user?.roles ?? [];
  const teacher = roles.includes('ROLE_TEACHER');
  const elevated = roles.includes('ROLE_ADMIN') || roles.includes('ROLE_MODERATOR');
  const cr = roles.includes('ROLE_CR');
  return { teacher, elevated, cr, crOnly: cr && !teacher && !elevated, canPropose: cr || teacher || elevated };
}

/** Reschedule, cancel and edit links: staff, the assigned teacher, or a CR of the targeted department. */
export function mayManage(user: Viewer, item: Pick<CourseworkItem, 'assignedTeacher' | 'targetDepartment'>): boolean {
  if (!user) return false;
  const r = courseworkRoles(user);
  if (r.elevated || item.assignedTeacher?.id === user.id) return true;
  return r.crOnly && (user.department ?? '').toUpperCase() === item.targetDepartment;
}

export function mayVerify(user: Viewer, item: Pick<CourseworkItem, 'assignedTeacher'>): boolean {
  if (!user) return false;
  return courseworkRoles(user).elevated || item.assignedTeacher?.id === user.id;
}

/** Only http(s) links become clickable pills; anything else (javascript:, data:) is never rendered as a link. */
export function isSafeHttpUrl(value: string | null | undefined): value is string {
  return Boolean(value && /^https?:\/\/[^\s/$.?#][^\s]*$/i.test(value));
}
