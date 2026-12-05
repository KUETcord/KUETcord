import type { CreateOpportunityPayload, OpportunityCategory, OpportunityMode } from '../../types/collab';

/** Raw values of the "Submit opportunity" form; dates come from `datetime-local` inputs (viewer's local time). */
export interface OpportunityFormValues {
  title: string;
  category: OpportunityCategory | '';
  organizer: string;
  sourceUrl: string;
  mode: OpportunityMode;
  registrationDeadline: string;
  startDate: string;
  endDate: string;
  teamSizeMin: string;
  teamSizeMax: string;
  eligibility: string;
  description: string;
}

export const EMPTY_OPPORTUNITY_FORM: OpportunityFormValues = {
  title: '',
  category: '',
  organizer: '',
  sourceUrl: '',
  mode: 'ONLINE',
  registrationDeadline: '',
  startDate: '',
  endDate: '',
  teamSizeMin: '1',
  teamSizeMax: '4',
  eligibility: '',
  description: '',
};

/** Same pattern as CreateOpportunityRequest.sourceUrl on the server. */
const SOURCE_URL = /^https?:\/\/[^\s/$.?#][^\s]*$/i;

/** `datetime-local` value ("2026-12-20T18:00") in the viewer's zone -> ISO-8601 UTC, or null when empty/invalid. */
export function localInputToIso(value: string): string | null {
  if (!value.trim()) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function parseSize(value: string): number | undefined {
  if (!value.trim()) return undefined;
  const n = Number(value);
  return Number.isInteger(n) ? n : NaN;
}

/** Builds the request body; returns null if a required date is missing (validation reports why). */
export function toOpportunityPayload(values: OpportunityFormValues): CreateOpportunityPayload | null {
  const registrationDeadline = localInputToIso(values.registrationDeadline);
  const startDate = localInputToIso(values.startDate);
  const endDate = localInputToIso(values.endDate);
  if (!values.category || !registrationDeadline || !startDate || !endDate) return null;
  return {
    title: values.title.trim(),
    category: values.category,
    organizer: values.organizer.trim(),
    sourceUrl: values.sourceUrl.trim(),
    mode: values.mode,
    registrationDeadline,
    startDate,
    endDate,
    teamSizeMin: parseSize(values.teamSizeMin),
    teamSizeMax: parseSize(values.teamSizeMax),
    eligibility: values.eligibility.trim() || undefined,
    description: values.description.trim() || undefined,
  };
}

/**
 * Client-side mirror of the Bean Validation rules on CreateOpportunityRequest, so the student sees the
 * problem before the round trip. The server still validates; this only saves a 400. Returns the first
 * problem, or null when the listing can be submitted.
 */
export function validateOpportunity(payload: CreateOpportunityPayload | null, nowMs: number): string | null {
  if (!payload) return 'Category, registration deadline, start and end are required';
  if (!payload.title.trim()) return 'Title is required';
  if (payload.title.trim().length > 150) return 'Title must be at most 150 characters';
  if (!payload.organizer.trim()) return 'Organizer is required';
  if (payload.organizer.trim().length > 100) return 'Organizer must be at most 100 characters';
  if (!payload.sourceUrl.trim()) return 'Official source link is required';
  if (payload.sourceUrl.length > 500 || !SOURCE_URL.test(payload.sourceUrl.trim())) {
    return 'Source URL must be a valid http(s) link';
  }
  const deadline = new Date(payload.registrationDeadline).getTime();
  const start = new Date(payload.startDate).getTime();
  const end = new Date(payload.endDate).getTime();
  if (deadline <= nowMs) return 'Registration deadline must be in the future';
  if (end < start) return 'End date must not be before start date';
  if (deadline > end) return 'Registration deadline must not be after the event ends';
  const min = payload.teamSizeMin ?? 1;
  const max = payload.teamSizeMax ?? Math.max(4, min);
  if (!Number.isInteger(min) || min < 1 || min > 20) return 'Minimum team size must be between 1 and 20';
  if (!Number.isInteger(max) || max < 1 || max > 20) return 'Maximum team size must be between 1 and 20';
  if (min > max) return 'Minimum team size cannot exceed maximum team size';
  if ((payload.eligibility?.length ?? 0) > 2000) return 'Eligibility must be at most 2000 characters';
  if ((payload.description?.length ?? 0) > 5000) return 'Description must be at most 5000 characters';
  return null;
}

/** Same rule as @PreAuthorize("hasAnyRole('MODERATOR', 'ADMIN')") on POST /opportunities/{id}/verify. */
export function canVerifyOpportunities(roles: readonly string[] | null | undefined): boolean {
  return Boolean(roles?.some((role) => role === 'ROLE_MODERATOR' || role === 'ROLE_ADMIN'));
}
