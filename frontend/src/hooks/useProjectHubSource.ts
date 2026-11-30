import { useMemo } from 'react';
import { useAuth } from '../context/AuthContext';
import { createDemoProjectHubSource } from '../lib/projecthub/demoProjectHubSource';
import { liveProjectHubSource, type ProjectHubSource } from '../lib/projecthub/projectHubSource';

/** Spring API when signed in, the preview store scoped to the preview role otherwise. */
export function useProjectHubSource(): { source: ProjectHubSource; demo: boolean } {
  const { user, isDemoMode } = useAuth();
  return useMemo(() => {
    if (isDemoMode && user) {
      return { source: createDemoProjectHubSource(user), demo: true };
    }
    return { source: liveProjectHubSource, demo: false };
  }, [isDemoMode, user]);
}
