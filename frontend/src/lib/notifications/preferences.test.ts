import { describe, expect, it } from 'vitest';
import { defaultModeFor, describePreference, effectiveMode, HOUR_MS, MODE_CHOICES, muteUntilFor } from './preferences';

const NOW = new Date('2026-11-29T10:00:00Z');

describe('notification preference helpers (mirror the backend Strategy defaults)', () => {
  it('defaults: DMs, groups and playgrounds notify on everything; channels and study circles on mentions', () => {
    expect(defaultModeFor('DIRECT')).toBe('ALL_MESSAGES');
    expect(defaultModeFor('GROUP_DM')).toBe('ALL_MESSAGES');
    expect(defaultModeFor('PLAYGROUND')).toBe('ALL_MESSAGES');
    expect(defaultModeFor('CHANNEL')).toBe('MENTIONS_ONLY');
    expect(defaultModeFor('STUDY_CIRCLE')).toBe('MENTIONS_ONLY');
  });

  it('an expired timed mute falls back to the type default; an open-ended mute never expires', () => {
    const expired = { mode: 'MUTED' as const, muteUntil: new Date(NOW.getTime() - 1).toISOString() };
    const active = { mode: 'MUTED' as const, muteUntil: new Date(NOW.getTime() + HOUR_MS).toISOString() };
    expect(effectiveMode(expired, 'CHANNEL', NOW)).toBe('MENTIONS_ONLY');
    expect(effectiveMode(active, 'CHANNEL', NOW)).toBe('MUTED');
    expect(effectiveMode({ mode: 'MUTED', muteUntil: null }, 'DIRECT', NOW)).toBe('MUTED');
    expect(effectiveMode(undefined, 'GROUP_DM', NOW)).toBe('ALL_MESSAGES');
  });

  it('menu choices produce the right muteUntil and status text', () => {
    const oneHour = MODE_CHOICES.find((c) => c.key === 'mute-1h')!;
    const forever = MODE_CHOICES.find((c) => c.key === 'mute-forever')!;
    const until = muteUntilFor(oneHour, NOW);
    expect(until).toBe(new Date(NOW.getTime() + HOUR_MS).toISOString());
    expect(muteUntilFor(forever, NOW)).toBeNull();
    expect(muteUntilFor(MODE_CHOICES[0], NOW)).toBeNull();

    expect(describePreference({ mode: 'MUTED', muteUntil: until }, 'GROUP_DM', NOW)).toMatch(/^Muted until \d{1,2}:\d{2}/);
    expect(describePreference({ mode: 'MUTED', muteUntil: null }, 'GROUP_DM', NOW)).toBe('Muted');
    expect(describePreference(undefined, 'CHANNEL', NOW)).toBe('Mentions only');
  });
});
