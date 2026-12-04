import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { ArrowLeft, BookOpen, GraduationCap, Hash, Loader2, MessageSquare, Shield, UserRound } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../context/RealtimeContext';
import { DEMO_DIRECTORY } from '../fixtures/messagingFixtures';
import { ApiError } from '../lib/api';
import { isDemoModeEnabled } from '../lib/demoMode';
import { cn, getInitials } from '../lib/format';
import { messagingApi } from '../lib/messagingApi';
import type { PublicUserProfile } from '../types/messaging';

const ROLE_LABELS: Record<string, { label: string; className: string }> = {
  ROLE_ADMIN: { label: 'Admin', className: 'border-rose-500/30 bg-rose-500/15 text-rose-300' },
  ROLE_MODERATOR: { label: 'Moderator', className: 'border-amber-500/30 bg-amber-500/15 text-amber-300' },
  ROLE_TEACHER: { label: 'Teacher', className: 'border-violet-500/30 bg-violet-500/15 text-violet-300' },
  ROLE_CR: { label: 'CR', className: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300' },
  ROLE_STUDENT: { label: 'Student', className: 'border-sky-500/30 bg-sky-500/15 text-sky-300' },
};

function findDemoProfile(
  params: { userId?: string; username?: string },
  signedInUser: ReturnType<typeof useAuth>['user'],
): PublicUserProfile | null {
  if (signedInUser) {
    const matchesSelf =
      (params.userId && Number(params.userId) === signedInUser.id) ||
      (params.username && signedInUser.username.toLowerCase() === params.username.toLowerCase());
    if (matchesSelf) {
      return {
        id: signedInUser.id,
        displayName: signedInUser.displayName,
        username: signedInUser.username,
        department: signedInUser.department,
        batch: signedInUser.batch,
        yearTerm: signedInUser.yearTerm ?? '3-2',
        rollNumber: signedInUser.rollNumber ?? null,
        bio: signedInUser.bio ?? 'KUET student on KUETcord.',
        avatarUrl: signedInUser.avatarUrl ?? null,
        roles: signedInUser.roles.length > 0 ? signedInUser.roles : ['ROLE_STUDENT'],
      };
    }
  }

  const found = DEMO_DIRECTORY.find((entry) => {
    if (params.userId && entry.id === Number(params.userId)) return true;
    if (params.username && entry.username?.toLowerCase() === params.username.toLowerCase()) return true;
    return false;
  });

  if (!found) return null;

  return {
    id: found.id,
    displayName: found.displayName,
    username: found.username ?? `user_${found.id}`,
    department: found.department,
    batch: found.batch,
    yearTerm: '3-2',
    rollNumber: `2107${String(found.id).padStart(3, '0')}`,
    bio: `${found.department ?? 'KUET'} ${found.batch ?? ''} student collaborating on KUETcord.`,
    avatarUrl: found.avatarUrl,
    roles: ['ROLE_STUDENT'],
  };
}

export function UserProfilePage() {
  const { userId, username } = useParams<{ userId?: string; username?: string }>();
  const navigate = useNavigate();
  const { user, isDemoMode } = useAuth();
  const { client } = useRealtime();
  // Production never falls back to the fixture directory, even before the socket has connected.
  const live = !isDemoMode && (client != null || !isDemoModeEnabled());

  const [profile, setProfile] = useState<PublicUserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [openingDm, setOpeningDm] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setNotFound(false);

    if (!live) {
      const demo = findDemoProfile({ userId, username }, user);
      setProfile(demo);
      setNotFound(demo == null);
      setLoading(false);
      return undefined;
    }

    const request = username
      ? messagingApi.getUserProfileByUsername(username)
      : userId && /^\d+$/.test(userId)
        ? messagingApi.getUserProfile(Number(userId))
        : Promise.reject(new ApiError(404, 'Invalid user identifier'));

    request
      .then((data) => {
        if (!cancelled) {
          setProfile(data);
          setNotFound(false);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setProfile(null);
        setNotFound(true);
        if (!(err instanceof ApiError && err.status === 404)) {
          toast.error('Could not load user profile');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [live, userId, username, user]);

  const handleBack = () => {
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate('/messaging');
    }
  };

  const handleMessage = async () => {
    if (!profile || openingDm) return;
    if (!live) {
      navigate('/chat');
      return;
    }
    setOpeningDm(true);
    try {
      const conv = await messagingApi.openDirect(profile.id);
      navigate(`/chat?c=${conv.id}`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not open direct message');
    } finally {
      setOpeningDm(false);
    }
  };

  const isSelf = profile != null && user != null && profile.id === user.id;

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={handleBack}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-1.5 text-sm font-medium text-slate-300 transition-transform duration-100 ease-out hover:border-slate-700 hover:bg-slate-800 hover:text-white active:scale-[0.97]"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
          Back
        </button>
      </div>

      {loading ? (
        <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/50 p-6" aria-busy="true">
          <div className="flex items-center gap-4">
            <div className="h-16 w-16 shrink-0 rounded-full bg-slate-800 motion-safe:animate-pulse" />
            <div className="flex-1 space-y-2">
              <div className="h-6 w-48 rounded bg-slate-800 motion-safe:animate-pulse" />
              <div className="h-4 w-32 rounded bg-slate-800/70 motion-safe:animate-pulse" />
            </div>
          </div>
          <div className="h-20 rounded-xl bg-slate-800/50 motion-safe:animate-pulse" />
        </div>
      ) : notFound || !profile ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-slate-800 bg-slate-900/50 p-10 text-center">
          <UserRound className="h-10 w-10 text-slate-600" aria-hidden="true" />
          <h1 className="text-2xl font-bold tracking-[-0.02em] text-white">User not found</h1>
          <p className="max-w-sm text-sm text-slate-400">
            We couldn&apos;t find an active campus profile matching this link.
          </p>
        </div>
      ) : (
        <section className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/60 shadow-xl">
          <div className="border-b border-slate-800 bg-gradient-to-r from-emerald-950/40 via-slate-900/60 to-slate-900/60 p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex min-w-0 items-center gap-4">
                {profile.avatarUrl ? (
                  <img
                    src={profile.avatarUrl}
                    alt={profile.displayName}
                    className="h-16 w-16 shrink-0 rounded-full border border-slate-700 object-cover"
                  />
                ) : (
                  <div
                    className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full border border-emerald-500/30 bg-emerald-600/20 text-lg font-bold text-emerald-200"
                    aria-hidden="true"
                  >
                    {getInitials(profile.displayName)}
                  </div>
                )}

                <div className="min-w-0">
                  <h1 className="truncate text-2xl font-bold tracking-[-0.02em] text-white">
                    {profile.displayName}
                  </h1>
                  <p className="truncate text-sm text-slate-400">@{profile.username}</p>

                  {profile.roles.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {profile.roles.map((role) => {
                        const badge = ROLE_LABELS[role] ?? {
                          label: role.replace(/^ROLE_/, ''),
                          className: 'border-slate-700 bg-slate-800 text-slate-300',
                        };
                        return (
                          <span
                            key={role}
                            className={cn(
                              'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold',
                              badge.className,
                            )}
                          >
                            <Shield className="h-3 w-3 shrink-0" aria-hidden="true" />
                            {badge.label}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {!isSelf && (
                <button
                  type="button"
                  onClick={handleMessage}
                  disabled={openingDm}
                  className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition-transform duration-100 ease-out hover:bg-emerald-500 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {openingDm ? (
                    <Loader2 className="h-4 w-4 shrink-0 motion-safe:animate-spin" aria-hidden="true" />
                  ) : (
                    <MessageSquare className="h-4 w-4 shrink-0" aria-hidden="true" />
                  )}
                  Message
                </button>
              )}
            </div>
          </div>

          <div className="space-y-5 p-6">
            {profile.bio && (
              <div>
                <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Bio</h2>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-200">{profile.bio}</p>
              </div>
            )}

            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                <dt className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                  <GraduationCap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Department
                </dt>
                <dd className="mt-1 text-sm font-semibold text-slate-100">{profile.department ?? '—'}</dd>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                <dt className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                  <BookOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Year-Term
                </dt>
                <dd className="mt-1 text-sm font-semibold text-slate-100 tabular-nums">{profile.yearTerm ?? '—'}</dd>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                <dt className="text-[11px] font-medium text-slate-500">Batch</dt>
                <dd className="mt-1 text-sm font-semibold text-slate-100 tabular-nums">{profile.batch ?? '—'}</dd>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                <dt className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                  <Hash className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Roll Number
                </dt>
                <dd className="mt-1 text-sm font-semibold text-slate-100 tabular-nums">{profile.rollNumber ?? '—'}</dd>
              </div>
            </dl>
          </div>
        </section>
      )}
    </div>
  );
}
