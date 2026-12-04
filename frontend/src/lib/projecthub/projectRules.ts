import type { UserSummary } from '../../types/domain';
import type { AcademicProject, ProjectAction, ProjectStatus } from '../../types/projectHub';

/**
 * Project Hub rules shared by the page (which buttons to show) and the preview store (what to refuse).
 * They mirror the server: ProjectLifecycle, AcademicActor and ProjectHubService.
 */

/** Mirrors ProjectLifecycle on the server: which statuses each action may start from. */
const ALLOWED_FROM: Record<Exclude<ProjectAction, 'PROPOSED'>, ProjectStatus[]> = {
  VERIFIED: ['UNVERIFIED', 'RESCHEDULED'],
  RESCHEDULED: ['UNVERIFIED', 'VERIFIED', 'RESCHEDULED'],
  CANCELLED: ['UNVERIFIED', 'VERIFIED', 'RESCHEDULED'],
  LINKS_UPDATED: ['UNVERIFIED', 'VERIFIED', 'RESCHEDULED'],
};

export function canTransition(status: ProjectStatus, action: Exclude<ProjectAction, 'PROPOSED'>): boolean {
  return ALLOWED_FROM[action].includes(status);
}

/** Role flags the hub's rules need, from the signed-in (or preview) user. */
export function projectRoles(user: Pick<UserSummary, 'id' | 'roles' | 'department'> | null) {
  const roles = user?.roles ?? [];
  const teacher = roles.includes('ROLE_TEACHER');
  const elevated = roles.includes('ROLE_ADMIN') || roles.includes('ROLE_MODERATOR');
  const cr = roles.includes('ROLE_CR');
  return { teacher, elevated, cr, crOnly: cr && !teacher && !elevated, canPropose: cr || teacher || elevated };
}

/** Can this user reschedule, cancel or edit links? Staff, the assigned teacher, or a CR of the target department. */
export function mayManageProject(user: Pick<UserSummary, 'id' | 'roles' | 'department'> | null, project: AcademicProject): boolean {
  if (!user) return false;
  const r = projectRoles(user);
  if (r.elevated || project.assignedTeacher?.id === user.id) return true;
  return r.crOnly && (user.department ?? '').toUpperCase() === project.targetDepartment;
}

export function mayVerifyProject(user: Pick<UserSummary, 'id' | 'roles' | 'department'> | null, project: AcademicProject): boolean {
  if (!user) return false;
  return projectRoles(user).elevated || project.assignedTeacher?.id === user.id;
}

