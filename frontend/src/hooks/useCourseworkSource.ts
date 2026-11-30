import { useMemo } from 'react';
import { useAuth } from '../context/AuthContext';
import { liveCourseworkSource, type CourseworkSource } from '../lib/coursework/courseworkSource';
import { createDemoCourseworkSource } from '../lib/coursework/demoCourseworkSource';

/** Spring API when signed in, the preview store scoped to the preview role otherwise. */
export function useCourseworkSource(): { source: CourseworkSource; demo: boolean } {
  const { user, isDemoMode } = useAuth();
  return useMemo(() => {
    if (isDemoMode && user) {
      return { source: createDemoCourseworkSource(user), demo: true };
    }
    return { source: liveCourseworkSource, demo: false };
  }, [isDemoMode, user]);
}
