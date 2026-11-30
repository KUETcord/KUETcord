import { useMemo } from 'react';
import { useAuth } from '../context/AuthContext';
import { createDemoStudySource } from '../lib/study/demoStudySource';
import { liveStudySource, type StudySource } from '../lib/study/studySource';

export interface StudySourceHandle {
  source: StudySource;
  demo: boolean;
  viewerId: number | null;
  /** CRs (batch notices), teachers, moderators and admins may publish to Campus Pulse (mirrors @PreAuthorize). */
  canPublish: boolean;
  /** A CR without a staff role: their notices are locked to their own department and need a Year-Term. */
  crOnly: boolean;
}

/** Spring API when signed in, the preview store scoped to the preview role otherwise. */
export function useStudySource(): StudySourceHandle {
  const { user, isDemoMode } = useAuth();
  const viewerId = user?.id ?? null;
  const displayName = user?.displayName ?? 'Guest';
  const roles = user?.roles;
  const department = user?.department ?? null;

  return useMemo(() => {
    const roleList = roles ?? [];
    const staff = roleList.some((r) => ['ROLE_TEACHER', 'ROLE_MODERATOR', 'ROLE_ADMIN'].includes(r));
    const crOnly = !staff && roleList.includes('ROLE_CR');
    const canPublish = staff || crOnly;
    if (isDemoMode && viewerId !== null) {
      return {
        source: createDemoStudySource({ id: viewerId, displayName }, roleList, { department }),
        demo: true,
        viewerId,
        canPublish,
        crOnly,
      };
    }
    return { source: liveStudySource, demo: false, viewerId, canPublish, crOnly };
  }, [isDemoMode, viewerId, displayName, roles, department]);
}
