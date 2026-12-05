import { describe, expect, it } from 'vitest';
import type { CreateOpportunityPayload } from '../../types/collab';
import { EMPTY_OPPORTUNITY_FORM, localInputToIso, toOpportunityPayload, validateOpportunity } from './opportunityForm';

const NOW = Date.parse('2026-12-01T00:00:00Z');
const DAY = 24 * 60 * 60 * 1000;
const at = (days: number) => new Date(NOW + days * DAY).toISOString();

function valid(overrides: Partial<CreateOpportunityPayload> = {}): CreateOpportunityPayload {
  return {
    title: 'KUET Datathon',
    category: 'HACKATHON',
    organizer: 'KUET Data Science Society',
    sourceUrl: 'https://datathon.kuet.ac.bd',
    registrationDeadline: at(3),
    startDate: at(5),
    endDate: at(6),
    ...overrides,
  };
}

describe('Submit opportunity form rules (mirror CreateOpportunityRequest)', () => {
  it('accepts a complete listing and applies no extra rules to optional fields', () => {
    expect(validateOpportunity(valid(), NOW)).toBeNull();
    expect(validateOpportunity(valid({ teamSizeMin: 3, teamSizeMax: 3, mode: 'HYBRID' }), NOW)).toBeNull();
  });

  it('rejects the same things the server rejects', () => {
    expect(validateOpportunity(valid({ title: '  ' }), NOW)).toBe('Title is required');
    expect(validateOpportunity(valid({ title: 'x'.repeat(151) }), NOW)).toBe('Title must be at most 150 characters');
    expect(validateOpportunity(valid({ sourceUrl: 'ftp://files.example' }), NOW)).toBe('Source URL must be a valid http(s) link');
    expect(validateOpportunity(valid({ registrationDeadline: at(-1) }), NOW)).toBe('Registration deadline must be in the future');
    expect(validateOpportunity(valid({ endDate: at(4) }), NOW)).toBe('End date must not be before start date');
    expect(validateOpportunity(valid({ registrationDeadline: at(7) }), NOW)).toBe(
      'Registration deadline must not be after the event ends',
    );
    expect(validateOpportunity(valid({ teamSizeMin: 5, teamSizeMax: 2 }), NOW)).toBe(
      'Minimum team size cannot exceed maximum team size',
    );
    expect(validateOpportunity(valid({ teamSizeMax: 21 }), NOW)).toBe('Maximum team size must be between 1 and 20');
  });

  it('turns form values into the request body and reports missing required dates', () => {
    expect(validateOpportunity(toOpportunityPayload(EMPTY_OPPORTUNITY_FORM), NOW)).toBe(
      'Category, registration deadline, start and end are required',
    );
    const payload = toOpportunityPayload({
      ...EMPTY_OPPORTUNITY_FORM,
      title: '  KUET Datathon ',
      category: 'HACKATHON',
      organizer: 'KUET DSS',
      sourceUrl: 'https://datathon.kuet.ac.bd',
      registrationDeadline: '2026-12-10T18:00',
      startDate: '2026-12-12T09:00',
      endDate: '2026-12-13T18:00',
      eligibility: '   ',
    });
    expect(payload).toMatchObject({ title: 'KUET Datathon', teamSizeMin: 1, teamSizeMax: 4, mode: 'ONLINE' });
    expect(payload?.eligibility).toBeUndefined();
    expect(payload?.registrationDeadline).toBe(localInputToIso('2026-12-10T18:00'));
    expect(localInputToIso('')).toBeNull();
  });
});
