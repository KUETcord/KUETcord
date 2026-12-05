import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from './AuthContext';
import { getAccessToken, setAccessToken } from '../lib/api';
import type { UserSummary } from '../types/domain';

const TOKEN_STORAGE_KEY = 'kuetcord_access_token';
const USER_STORAGE_KEY = 'kuetcord_auth_user';

const LIVE_USER: UserSummary = {
  id: 42,
  email: 'abir@stud.kuet.ac.bd',
  displayName: 'Abir Hossain',
  username: 'abir21',
  globalRole: 'STUDENT',
  roles: ['ROLE_STUDENT'],
  department: 'CSE',
  batch: '2021',
  yearTerm: '3-2',
  rollNumber: '2107042',
  bio: null,
  avatarUrl: null,
  hasLocalPassword: true,
  emailVerified: true,
  status: 'ACTIVE',
};

function okEnvelope<T>(data: T): Response {
  return new Response(
    JSON.stringify({
      success: true,
      data,
      timestamp: '2026-12-05T12:00:00Z',
    }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    },
  );
}

function errorResponse(status: number, message: string): Response {
  return new Response(
    JSON.stringify({
      status,
      error: status === 401 ? 'Unauthorized' : 'Error',
      message,
    }),
    {
      status,
      headers: { 'Content-Type': 'application/json' },
    },
  );
}

function AuthProbe() {
  const { user, isDemoMode, login, logout } = useAuth();
  return (
    <div>
      <div data-testid="user-name">{user ? user.displayName : 'SIGNED_OUT'}</div>
      <div data-testid="demo-mode">{isDemoMode ? 'DEMO' : 'LIVE'}</div>
      <button type="button" onClick={() => void login('abir@stud.kuet.ac.bd', 'SecretPass!1')}>
        Sign In
      </button>
      <button type="button" onClick={() => logout()}>
        Sign Out
      </button>
    </div>
  );
}

describe('AuthProvider session persistence across refresh', () => {
  beforeEach(() => {
    vi.stubEnv('DEV', false);
    vi.stubEnv('PROD', true);
    vi.stubEnv('VITE_ENABLE_DEMO_MODE', '');
    setAccessToken(null);
    window.localStorage.clear();
  });

  afterEach(() => {
    setAccessToken(null);
    window.localStorage.clear();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('persists token and user on login, restores immediately on refresh, and revalidates via GET /me', async () => {
    const refreshedUser: UserSummary = { ...LIVE_USER, displayName: 'Abir Hossain (Refreshed)' };

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith('/auth/login')) {
        return okEnvelope({
          accessToken: 'jwt-persisted-token',
          tokenType: 'Bearer',
          expiresIn: 3600,
          user: LIVE_USER,
        });
      }
      if (url.endsWith('/me')) {
        const headers = new Headers(init?.headers);
        expect(headers.get('Authorization')).toBe('Bearer jwt-persisted-token');
        return okEnvelope(refreshedUser);
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    });

    const firstRender = render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>,
    );

    expect(screen.getByTestId('user-name')).toHaveTextContent('SIGNED_OUT');

    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));

    await waitFor(() => {
      expect(screen.getByTestId('user-name')).toHaveTextContent('Abir Hossain');
    });
    expect(screen.getByTestId('demo-mode')).toHaveTextContent('LIVE');
    expect(window.localStorage.getItem(TOKEN_STORAGE_KEY)).toBe('jwt-persisted-token');
    expect(JSON.parse(window.localStorage.getItem(USER_STORAGE_KEY) ?? 'null')).toEqual(LIVE_USER);

    // Simulate a full page refresh by unmounting and remounting <AuthProvider>.
    firstRender.unmount();

    render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>,
    );

    // Restored synchronously on mount with zero flash of signed-out state.
    expect(screen.getByTestId('user-name')).toHaveTextContent('Abir Hossain');
    expect(screen.getByTestId('demo-mode')).toHaveTextContent('LIVE');

    // Background GET /me revalidates with the stored Bearer token and updates stored user.
    await waitFor(() => {
      expect(screen.getByTestId('user-name')).toHaveTextContent('Abir Hossain (Refreshed)');
    });
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringMatching(/\/me$/),
      expect.objectContaining({ headers: expect.any(Headers) }),
    );
    expect(JSON.parse(window.localStorage.getItem(USER_STORAGE_KEY) ?? 'null')).toEqual(refreshedUser);
  });

  it('clears localStorage and signs out cleanly when GET /me returns 401 on refresh', async () => {
    setAccessToken('expired-jwt-token');
    window.localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(LIVE_USER));

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(errorResponse(401, 'JWT expired'));

    render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>,
    );

    // Initially restored from storage before /me rejects.
    expect(screen.getByTestId('user-name')).toHaveTextContent('Abir Hossain');

    await waitFor(() => {
      expect(screen.getByTestId('user-name')).toHaveTextContent('SIGNED_OUT');
    });

    expect(getAccessToken()).toBeNull();
    expect(window.localStorage.getItem(TOKEN_STORAGE_KEY)).toBeNull();
    expect(window.localStorage.getItem(USER_STORAGE_KEY)).toBeNull();
    expect(screen.getByTestId('demo-mode')).toHaveTextContent('LIVE');
  });

  it('keeps the restored session intact when GET /me fails with a transient 503 error', async () => {
    setAccessToken('valid-jwt-token');
    window.localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(LIVE_USER));

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(errorResponse(503, 'Service temporarily unavailable'));

    render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>,
    );

    expect(screen.getByTestId('user-name')).toHaveTextContent('Abir Hossain');

    // Give the rejected /me promise a tick to settle and confirm the user remains signed in.
    await waitFor(() => {
      expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByTestId('user-name')).toHaveTextContent('Abir Hossain');
    expect(window.localStorage.getItem(TOKEN_STORAGE_KEY)).toBe('valid-jwt-token');
    expect(window.localStorage.getItem(USER_STORAGE_KEY)).not.toBeNull();
  });

  it('clears both localStorage keys on logout so a subsequent refresh stays signed out', async () => {
    setAccessToken('active-jwt-token');
    window.localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(LIVE_USER));

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(okEnvelope(LIVE_USER));

    const firstRender = render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>,
    );

    expect(screen.getByTestId('user-name')).toHaveTextContent('Abir Hossain');

    fireEvent.click(screen.getByRole('button', { name: 'Sign Out' }));

    expect(screen.getByTestId('user-name')).toHaveTextContent('SIGNED_OUT');
    expect(getAccessToken()).toBeNull();
    expect(window.localStorage.getItem(TOKEN_STORAGE_KEY)).toBeNull();
    expect(window.localStorage.getItem(USER_STORAGE_KEY)).toBeNull();

    firstRender.unmount();
    fetchSpy.mockClear();

    // Subsequent refresh stays signed out and does not call /me.
    render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>,
    );

    expect(screen.getByTestId('user-name')).toHaveTextContent('SIGNED_OUT');
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
