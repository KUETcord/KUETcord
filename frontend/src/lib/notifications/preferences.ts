import type { ConversationType } from '../../types/messaging';
import type { NotificationMode, NotificationPreference } from '../../types/notifications';

/** Mirrors NotificationPolicy.defaultMode on the backend. */
export function defaultModeFor(type: ConversationType): NotificationMode {
  return type === 'CHANNEL' || type === 'STUDY_CIRCLE' ? 'MENTIONS_ONLY' : 'ALL_MESSAGES';
}

/** What applies right now: an expired timed mute falls back to the type default (as on the server). */
export function effectiveMode(
  preference: Pick<NotificationPreference, 'mode' | 'muteUntil'> | undefined,
  type: ConversationType,
  now: Date = new Date(),
): NotificationMode {
  if (!preference) return defaultModeFor(type);
  if (preference.mode === 'MUTED' && preference.muteUntil && new Date(preference.muteUntil) <= now) {
    return defaultModeFor(type);
  }
  return preference.mode;
}

/** A menu choice: either a plain mode or a mute with an optional duration. */
export interface ModeChoice {
  key: string;
  label: string;
  mode: NotificationMode;
  muteForMs?: number;
}

export const HOUR_MS = 60 * 60 * 1000;

export const MODE_CHOICES: ModeChoice[] = [
  { key: 'all', label: 'All messages', mode: 'ALL_MESSAGES' },
  { key: 'mentions', label: 'Mentions only', mode: 'MENTIONS_ONLY' },
  { key: 'mute-1h', label: 'Mute for 1 hour', mode: 'MUTED', muteForMs: HOUR_MS },
  { key: 'mute-8h', label: 'Mute for 8 hours', mode: 'MUTED', muteForMs: 8 * HOUR_MS },
  { key: 'mute-forever', label: 'Mute until I turn it back on', mode: 'MUTED' },
];

export function muteUntilFor(choice: ModeChoice, now: Date = new Date()): string | null {
  return choice.mode === 'MUTED' && choice.muteForMs ? new Date(now.getTime() + choice.muteForMs).toISOString() : null;
}

/** Short status for the trigger, e.g. "Muted until 3:40 PM" or "Mentions only". */
export function describePreference(
  preference: Pick<NotificationPreference, 'mode' | 'muteUntil'> | undefined,
  type: ConversationType,
  now: Date = new Date(),
): string {
  const mode = effectiveMode(preference, type, now);
  if (mode === 'ALL_MESSAGES') return 'All messages';
  if (mode === 'MENTIONS_ONLY') return 'Mentions only';
  if (!preference?.muteUntil) return 'Muted';
  const until = new Date(preference.muteUntil);
  const sameDay = until.toDateString() === now.toDateString();
  const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' }).format(until);
  return sameDay
    ? `Muted until ${time}`
    : `Muted until ${new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(until)}, ${time}`;
}
