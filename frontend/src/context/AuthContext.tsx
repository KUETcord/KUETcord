import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { ApiError, authApi, getAccessToken, setAccessToken, type UpdateProfilePayload } from '../lib/api';
import { isDemoModeEnabled } from '../lib/demoMode';
import {
  DEMO_ADMIN_USER,
  DEMO_CR_USER,
  DEMO_STUDENT_USER,
  DEMO_TEACHER_USER,
} from '../fixtures/ctHubFixtures';
import type { UserSummary } from '../types/domain';

export type DemoPreviewRole = 'ADMIN' | 'TEACHER' | 'CR' | 'STUDENT';

interface AuthContextValue {
  user: UserSummary | null;
  isDemoMode: boolean;
  canProposeCt: boolean;
  canApproveCt: boolean;
  canRescheduleOrCancelCt: boolean;
  canAccessAdminConsole: boolean;
  login: (email: string, password: string) => Promise<UserSummary>;
  register: (payload: {
    email: string;
    password: string;
    displayName: string;
    department?: string;
    batch?: string;
    yearTerm?: string;
    rollNumber?: string;
    bio?: string;
  }) => Promise<UserSummary>;
  verifyEmail: (token: string) => Promise<UserSummary>;
  resendVerification: (email: string) => Promise<void>;
  updateProfile: (payload: UpdateProfilePayload) => Promise<UserSummary>;
  changePassword: (payload: { currentPassword?: string; newPassword: string }) => Promise<void>;
  enterDemoMode: (role: DemoPreviewRole) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const USER_STORAGE_KEY = 'kuetcord_auth_user';

function readStoredUser(): UserSummary | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(USER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as UserSummary | null;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.id !== 'number') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeStoredUser(user: UserSummary | null): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    if (user) {
      window.localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
    } else {
      window.localStorage.removeItem(USER_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in restricted contexts (e.g., private mode or tests).
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  // Restore persisted live session synchronously to prevent a flash of logged-out UI on refresh;
  // otherwise dev and tests open in the interactive preview as a sample CR while production starts signed out.
  const [user, setUser] = useState<UserSummary | null>(() => {
    if (getAccessToken()) {
      const stored = readStoredUser();
      if (stored) return stored;
    }
    return isDemoModeEnabled() ? DEMO_CR_USER : null;
  });
  const [isDemoMode, setIsDemoMode] = useState<boolean>(() => {
    if (getAccessToken() && readStoredUser()) {
      return false;
    }
    return isDemoModeEnabled();
  });

  // Silently validate & refresh the persisted JWT session on mount.
  useEffect(() => {
    const token = getAccessToken();
    if (!token) return;

    let cancelled = false;
    authApi
      .me()
      .then((fresh) => {
        if (cancelled || getAccessToken() !== token) return;
        writeStoredUser(fresh);
        setUser(fresh);
        setIsDemoMode(false);
      })
      .catch((err) => {
        if (cancelled || getAccessToken() !== token) return;
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          setAccessToken(null);
          writeStoredUser(null);
          setUser(null);
          setIsDemoMode(false);
        }
        // Keep the restored session intact on network/5xx errors so transient backend blips do not log the user out.
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const response = await authApi.login({ email, password });
    setAccessToken(response.accessToken);
    writeStoredUser(response.user);
    setUser(response.user);
    setIsDemoMode(false);
    toast.success(`Signed in as ${response.user.displayName}`);
    return response.user;
  }, []);

  const register = useCallback(
    async (payload: {
      email: string;
      password: string;
      displayName: string;
      department?: string;
      batch?: string;
      yearTerm?: string;
      rollNumber?: string;
      bio?: string;
    }) => {
      const created = await authApi.register(payload);
      toast.success('Account created. Check your KUET institutional inbox for the verification token.');
      return created;
    },
    [],
  );

  const verifyEmail = useCallback(async (token: string) => {
    const verified = await authApi.verifyEmail(token);
    toast.success('Institutional email verified! You can now sign in.');
    return verified;
  }, []);

  const resendVerification = useCallback(async (email: string) => {
    await authApi.resendVerification(email);
    toast.success('Verification email dispatched.');
  }, []);

  const updateProfile = useCallback(
    async (payload: UpdateProfilePayload): Promise<UserSummary> => {
      if (isDemoMode) {
        if (!user) throw new Error('Not signed in');
        const next: UserSummary = {
          ...user,
          displayName: payload.displayName?.trim() || user.displayName,
          username: payload.username?.trim().toLowerCase() || user.username,
          department:
            payload.department !== undefined
              ? payload.department.trim().toUpperCase() || null
              : user.department,
          batch: payload.batch !== undefined ? payload.batch.trim() || null : user.batch,
          yearTerm:
            payload.yearTerm !== undefined ? payload.yearTerm.trim() || null : user.yearTerm,
          rollNumber:
            payload.rollNumber !== undefined ? payload.rollNumber.trim() || null : user.rollNumber,
          bio: payload.bio !== undefined ? payload.bio.trim() || null : user.bio,
          avatarUrl: payload.clearAvatar
            ? null
            : payload.avatarUrl !== undefined
              ? payload.avatarUrl || null
              : user.avatarUrl,
        };
        setUser(next);
        toast.success('Account profile updated');
        return next;
      }

      const updated = await authApi.updateMe(payload);
      writeStoredUser(updated);
      setUser(updated);
      toast.success('Account profile updated');
      return updated;
    },
    [isDemoMode, user],
  );

  const changePassword = useCallback(
    async (payload: { currentPassword?: string; newPassword: string }): Promise<void> => {
      if (isDemoMode) {
        if (payload.newPassword.length < 8) {
          throw new Error('New password must be at least 8 characters');
        }
        toast.success('Password updated in interactive preview');
        return;
      }
      await authApi.changePassword(payload);
      toast.success('Password updated successfully');
    },
    [isDemoMode],
  );

  const enterDemoMode = useCallback((role: DemoPreviewRole) => {
    if (!isDemoModeEnabled()) return;
    setAccessToken(null);
    writeStoredUser(null);
    setIsDemoMode(true);
    const nextUser =
      role === 'ADMIN'
        ? DEMO_ADMIN_USER
        : role === 'TEACHER'
          ? DEMO_TEACHER_USER
          : role === 'CR'
            ? DEMO_CR_USER
            : DEMO_STUDENT_USER;
    setUser(nextUser);
    toast.info(`Switched preview role to ${nextUser.displayName} (${role})`);
  }, []);

  const logout = useCallback(() => {
    setAccessToken(null);
    writeStoredUser(null);
    setUser(null);
    setIsDemoMode(false);
    toast('Signed out of KUETcord');
  }, []);

  const canProposeCt = useMemo(() => {
    if (!user) return false;
    return ['CR', 'TEACHER', 'MODERATOR', 'ADMIN'].includes(user.globalRole);
  }, [user]);

  const canApproveCt = useMemo(() => {
    if (!user) return false;
    return ['TEACHER', 'MODERATOR', 'ADMIN'].includes(user.globalRole);
  }, [user]);

  const canRescheduleOrCancelCt = useMemo(() => {
    if (!user) return false;
    return ['CR', 'TEACHER', 'MODERATOR', 'ADMIN'].includes(user.globalRole);
  }, [user]);

  const canAccessAdminConsole = useMemo(() => {
    if (!user) return false;
    return ['MODERATOR', 'ADMIN'].includes(user.globalRole);
  }, [user]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isDemoMode,
      canProposeCt,
      canApproveCt,
      canRescheduleOrCancelCt,
      canAccessAdminConsole,
      login,
      register,
      verifyEmail,
      resendVerification,
      updateProfile,
      changePassword,
      enterDemoMode,
      logout,
    }),
    [
      user,
      isDemoMode,
      canProposeCt,
      canApproveCt,
      canRescheduleOrCancelCt,
      canAccessAdminConsole,
      login,
      register,
      verifyEmail,
      resendVerification,
      updateProfile,
      changePassword,
      enterDemoMode,
      logout,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside <AuthProvider>');
  }
  return ctx;
}

export function extractErrorMessage(err: unknown, fallback = 'Something went wrong'): string {
  if (err instanceof ApiError) {
    if (err.validationErrors) {
      const firstFieldErr = Object.values(err.validationErrors)[0];
      if (firstFieldErr) return firstFieldErr;
    }
    return err.message;
  }
  if (err instanceof Error) {
    return err.message;
  }
  return fallback;
}
