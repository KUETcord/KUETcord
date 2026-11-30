import { beforeEach, describe, expect, it } from 'vitest';
import { DEMO_ADMIN_USER, DEMO_CR_USER, DEMO_STUDENT_USER, DEMO_TEACHER_USER } from '../../fixtures/ctHubFixtures';
import { createDemoProjectHubSource, resetDemoProjectStore } from './demoProjectHubSource';
import { canTransition, mayManageProject, mayVerifyProject } from './projectRules';

const future = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

describe('Project Hub rules and preview store (Phase 7)', () => {
  beforeEach(() => resetDemoProjectStore());

  it('lifecycle table mirrors the server: approve proposals and moved projects; cancelled is final', () => {
    expect(canTransition('UNVERIFIED', 'VERIFIED')).toBe(true);
    expect(canTransition('RESCHEDULED', 'VERIFIED')).toBe(true);
    expect(canTransition('VERIFIED', 'VERIFIED')).toBe(false);
    expect(canTransition('VERIFIED', 'RESCHEDULED')).toBe(true);
    expect(canTransition('CANCELLED', 'RESCHEDULED')).toBe(false);
    expect(canTransition('CANCELLED', 'LINKS_UPDATED')).toBe(false);
  });

  it('filters by the batch a project targets, never the course department (EEE 3110 shows for CSE 3-2)', async () => {
    const source = createDemoProjectHubSource(DEMO_STUDENT_USER);
    const cse32 = await source.list({ department: 'CSE', yearTerm: '3-2' });
    expect(cse32.map((p) => p.id)).toEqual([2, 3, 1]);
    expect(cse32.find((p) => p.id === 3)).toMatchObject({ courseDepartment: 'EEE', crossDepartment: true });
    expect(await source.list({ department: 'EEE' })).toEqual([]);
  });

  it('a CR may propose an EEE course for CSE but never target EEE (403); students cannot propose', async () => {
    const cr = createDemoProjectHubSource(DEMO_CR_USER);
    const created = await cr.propose({ courseOfferingId: 103, teacherId: 12, title: 'Filter bank', dueAt: future(10), targetYearTerm: '3-2' });
    expect(created).toMatchObject({ status: 'UNVERIFIED', targetDepartment: 'CSE', crossDepartment: true, version: 0 });

    await expect(cr.propose({ courseOfferingId: 103, teacherId: 12, title: 'X', dueAt: future(10), targetDepartment: 'EEE' }))
      .rejects.toMatchObject({ status: 403 });
    await expect(createDemoProjectHubSource(DEMO_STUDENT_USER).propose({ courseOfferingId: 101, teacherId: 10, title: 'X', dueAt: future(3) }))
      .rejects.toMatchObject({ status: 403 });
  });

  it('every write needs the current version (409 when stale); approving twice or touching a cancelled project is 409', async () => {
    const teacher = createDemoProjectHubSource(DEMO_TEACHER_USER);
    await expect(teacher.verify(2, 5)).rejects.toMatchObject({ status: 409 });
    const approved = await teacher.verify(2, 0);
    expect(approved).toMatchObject({ status: 'VERIFIED', version: 1 });
    await expect(teacher.verify(2, 1)).rejects.toMatchObject({ status: 409 });

    const cr = createDemoProjectHubSource(DEMO_CR_USER);
    await cr.cancel(2, { reason: 'Merged', expectedVersion: 1 });
    await expect(cr.reschedule(2, { newDueAt: future(4), reason: 'Again', expectedVersion: 2 })).rejects.toMatchObject({ status: 409 });
    expect((await cr.detail(2)).history.map((h) => h.action)).toEqual(['CANCELLED', 'VERIFIED', 'PROPOSED']);
  });

  it('who may act: the assigned teacher approves; CRs manage only their department; admins everything', async () => {
    const [project] = await createDemoProjectHubSource(DEMO_STUDENT_USER).list({ courseId: 103 });
    expect(mayVerifyProject(DEMO_TEACHER_USER, project)).toBe(false); // assigned to Prof. Rafiqul (id 12)
    expect(mayVerifyProject(DEMO_ADMIN_USER, project)).toBe(true);
    expect(mayManageProject(DEMO_CR_USER, project)).toBe(true);
    expect(mayManageProject({ ...DEMO_CR_USER, department: 'EEE' }, project)).toBe(false);
    expect(mayManageProject(DEMO_STUDENT_USER, project)).toBe(false);

    await expect(createDemoProjectHubSource(DEMO_TEACHER_USER).verify(3, 2)).rejects.toMatchObject({ status: 403 });
    const links = await createDemoProjectHubSource(DEMO_CR_USER).updateLinks(3, { submissionLink: 'https://forms.gle/x', expectedVersion: 2 });
    expect(links.submissionLink).toBe('https://forms.gle/x');
    await expect(createDemoProjectHubSource(DEMO_CR_USER).updateLinks(3, { submissionLink: 'javascript:alert(1)', expectedVersion: 3 }))
      .rejects.toMatchObject({ status: 400 });
  });
});
