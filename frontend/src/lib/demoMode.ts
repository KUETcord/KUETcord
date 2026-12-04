/**
 * Demo / preview mode lets reviewers click through every hub on fixture data with no backend:
 * the app starts signed in as a sample CR, the sign-in page offers one-click role buttons, and
 * hubs, chat and notifications fall back to local fixtures.
 *
 * It is on for `npm run dev` and Vitest (import.meta.env.DEV is true there) and off in production
 * builds, so the live site only ever shows real accounts and real data. A preview deployment can
 * opt back in with VITE_ENABLE_DEMO_MODE=true.
 *
 * Read at call time (not cached in a module constant) so tests can flip it with vi.stubEnv.
 */
export function isDemoModeEnabled(): boolean {
  return import.meta.env.DEV || import.meta.env.VITE_ENABLE_DEMO_MODE === 'true';
}
