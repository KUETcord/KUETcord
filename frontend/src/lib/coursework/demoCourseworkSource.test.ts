import { beforeEach, describe, expect, it } from 'vitest';
import { DEMO_CR_USER } from '../../fixtures/ctHubFixtures';
import { ApiError } from '../api';
import { createDemoCourseworkSource, resetDemoCourseworkStore } from './demoCourseworkSource';

const in7days = () => new Date(Date.now() + 7 * 86_400_000).toISOString();

async function rejects(promise: Promise<unknown>, status: number) {
  const err = await promise.then(() => null, (e: unknown) => e);
  expect(err).toBeInstanceOf(ApiError);
  expect((err as ApiError).status).toBe(status);
}

describe('demo coursework store mirrors the server rules', () => {
  beforeEach(() => resetDemoCourseworkStore());

  it('filters by type and by the target batch, never by the course department', async () => {
    const source = createDemoCourseworkSource(DEMO_CR_USER);
    const assignments = await source.list({ type: 'ASSIGNMENT', department: 'cse', yearTerm: '3-2' });
    expect(assignments.map((a) => a.id)).toEqual([2, 1]); // due order; #2 is the EEE 3110 report
    expect(assignments.every((a) => a.workType === 'ASSIGNMENT')).toBe(true);
    expect(await source.list({ type: 'ASSIGNMENT', department: 'EEE' })).toEqual([]);
    expect((await source.list({ type: 'PRESENTATION' })).map((p) => p.id).sort()).toEqual([4, 5]);
  });

  it('CR own-department rule (403), stale version (409), cancelled is final (409), unsafe link (400)', async () => {
    const source = createDemoCourseworkSource(DEMO_CR_USER);
    await rejects(source.propose({
      workType: 'ASSIGNMENT', courseOfferingId: 103, teacherId: 12, title: 'For EEE', dueAt: in7days(), targetDepartment: 'EEE',
    }), 403);

    const created = await source.propose({ workType: 'ASSIGNMENT', courseOfferingId: 103, teacherId: 12, title: 'Mine', dueAt: in7days() });
    expect(created.targetDepartment).toBe('CSE');
    expect(created.crossDepartment).toBe(true);

    await rejects(source.updateLinks(created.id, { submissionLink: 'https://x.org/a', expectedVersion: 5 }), 409);
    await rejects(source.updateLinks(created.id, { submissionLink: 'javascript:alert(1)', expectedVersion: 0 }), 400);

    const cancelled = await source.cancel(created.id, { reason: 'Duplicate', expectedVersion: 0 });
    expect(cancelled.status).toBe('CANCELLED');
    await rejects(source.reschedule(created.id, { newDueAt: in7days(), reason: 'Again', expectedVersion: 1 }), 409);
    expect((await source.detail(created.id)).history.map((h) => h.action)).toEqual(['CANCELLED', 'PROPOSED']);
  });
});
