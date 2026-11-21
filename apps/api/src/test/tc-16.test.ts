import { describe, expect, it } from 'vitest';
import { db } from '../db/kysely';
import { withAction } from '../db/withAction';
import { cmd, expectError, login, q, useTestDatabase } from './helpers';

useTestDatabase();

interface ProjectStructure {
  sections: Array<{
    id: number;
    code: string;
    areas: Array<{ id: number; code: string }>;
  }>;
}

describe('TC-16: Lập Công việc (FR-16)', () => {
  it('lập, sửa, nhân bản, giới hạn theo khu vực và chỉ xóa Công việc chưa từng giao', async () => {
    const suffix = String(Date.now());
    const manager = await login('0900000002');
    const coordinator = await login('0900000003');
    const projectId = 1;
    const sections = await q<ProjectStructure>(manager, 'PROJECT_STRUCTURE', { projectId });
    expect(sections.response.status).toBe(200);
    const section = sections.body.sections.find((item) => item.code === 'NX');
    expect(section).toBeDefined();

    const areaRows = await db
      .selectFrom('area')
      .select(['id', 'code'])
      .where('project_id', '=', String(projectId))
      .where('code', 'in', ['K1', 'K2', 'K3'])
      .execute();
    expect(areaRows).toHaveLength(3);
    const sourceArea = areaRows.find((area) => area.code === 'K1')!;
    const destinations = areaRows.filter((area) => area.code !== 'K1');
    const createdArea = await cmd<{ ok: true; id: number }>(manager, 'AREA_CREATE', {
      sectionId: section!.id,
      code: `T16${suffix.slice(-5)}`,
      name: 'Khu vực kiểm chứng TC-16',
    });
    expect(createdArea.response.status).toBe(200);
    const outOfScopeArea = await cmd<{ ok: true; id: number }>(manager, 'AREA_CREATE', {
      sectionId: section!.id,
      code: `T17${suffix.slice(-5)}`,
      name: 'Khu vực ngoài phạm vi TC-16',
    });
    expect(outOfScopeArea.response.status).toBe(200);

    const members = await q<Array<{ memberId: number; accountId: number; role: string }>>(manager, 'PROJECT_MEMBERS', { projectId });
    const coordinatorMember = members.body.find((member) => member.accountId === coordinator.accountId && member.role === 'COORDINATOR');
    expect(coordinatorMember).toBeDefined();
    const assignedAreaIds = [...areaRows.map((area) => Number(area.id)), createdArea.body.id];
    await cmd(manager, 'MEMBER_SET_AREAS', { memberId: coordinatorMember!.memberId, areaIds: assignedAreaIds });

    const workTypes = await q<Array<{ id: number; code: string; effectiveVersionId: number | null }>>(manager, 'WORK_TYPES', { projectId, onlyUsable: true });
    const workType = workTypes.body.find((item) => item.code === 'LCV-02');
    expect(workType?.effectiveVersionId).toBeTruthy();
    const plan = {
      projectId,
      areaId: Number(sourceArea.id),
      workTypeId: workType!.id,
      name: `Công việc TC-16 ${suffix}`,
      description: 'Gia công và lắp dựng cốt thép',
      plannedStartDate: '2026-10-30',
      dueDate: '2026-11-05',
      plannedQuantity: 4.2,
      unit: 'tấn',
      technicalRequirements: 'Thép CB400-V',
      referenceDocuments: 'KC-M-01 rev.2',
      predecessorIds: [],
    };

    await expectError(cmd(coordinator, 'TASK_CREATE', { ...plan, areaId: outOfScopeArea.body.id }), 'FORBIDDEN');
    await expectError(cmd(coordinator, 'TASK_CREATE', { ...plan, dueDate: '2026-10-29' }), 'VALIDATION');
    await expectError(cmd(coordinator, 'TASK_CREATE', { ...plan, plannedQuantity: 4.25, unit: undefined }), 'VALIDATION');
    await expectError(cmd(coordinator, 'TASK_CREATE', { ...plan, plannedQuantity: undefined, unit: 'tấn' }), 'VALIDATION');
    await expectError(cmd(coordinator, 'TASK_CREATE', { ...plan, plannedQuantity: 4.234 }), 'VALIDATION');
    await expectError(cmd(coordinator, 'TASK_CREATE', { ...plan, unit: 'm3' }), 'VALIDATION');

    const created = await cmd<{ ok: true; id: number; data?: { code?: string } }>(coordinator, 'TASK_CREATE', plan);
    expect(created.response.status).toBe(200);
    expect(created.body.id).toBeGreaterThan(0);
    const source = await db.selectFrom('task').selectAll().where('id', '=', String(created.body.id)).executeTakeFirstOrThrow();
    expect(source.code).toMatch(/^K1-\d{3}$/);
    expect(source.status).toBe('UNASSIGNED');
    expect(source.catalog_version_id).toBe(String(workType!.effectiveVersionId));

    const unplanned = await cmd<{ ok: true; id: number }>(coordinator, 'TASK_CREATE', {
      ...plan,
      name: `Công việc chưa khai báo khối lượng TC-16 ${Date.now()}`,
      plannedQuantity: undefined,
      unit: undefined,
    });
    expect(unplanned.response.status).toBe(200);
    await expectError(cmd(coordinator, 'TASK_UPDATE_DRAFT', { taskId: unplanned.body.id, unit: 'm³' }), 'VALIDATION');

    const draftDetail = await q<{ id: number; code: string; name: string; areaId: number; workTypeId: number; plannedStartDate: string; dueDate: string; everAssigned: boolean; allowedActions: Array<{ action: string }> }>(
      coordinator,
      'TASK',
      { taskId: created.body.id },
    );
    expect(draftDetail.response.status).toBe(200);
    expect(draftDetail.body).toMatchObject({ id: created.body.id, code: source.code, name: plan.name, areaId: Number(sourceArea.id), workTypeId: workType!.id, everAssigned: false });
    expect(draftDetail.body.allowedActions.map((action) => action.action)).toEqual(expect.arrayContaining(['EDIT_DRAFT', 'DELETE', 'CLONE']));

    const tracking = await q<{ items: Array<{ id: number; code: string; name: string; workTypeId: number; status: string }>; total: number }>(
      coordinator,
      'TASK_TRACKING',
      { projectId, page: 1, pageSize: 20, myAreasOnly: true, q: suffix },
    );
    expect(tracking.response.status).toBe(200);
    expect(tracking.body.total).toBe(1);
    expect(tracking.body.items).toEqual([
      expect.objectContaining({
        id: created.body.id,
        code: source.code,
        name: plan.name,
        workTypeId: workType!.id,
        status: 'UNASSIGNED',
      }),
    ]);

    const dependent = await cmd<{ ok: true; id: number }>(coordinator, 'TASK_CREATE', {
      ...plan,
      name: `Công việc phụ thuộc TC-16 ${suffix}`,
      predecessorIds: [created.body.id],
    });
    expect(dependent.response.status).toBe(200);
    const dependencyRows = await db.selectFrom('task_predecessor').select(['task_id', 'predecessor_id']).where('task_id', '=', String(dependent.body.id)).execute();
    expect(dependencyRows).toEqual([{ task_id: String(dependent.body.id), predecessor_id: String(created.body.id) }]);
    await expectError(cmd(coordinator, 'TASK_SET_PREDECESSORS', {
      taskId: created.body.id,
      predecessorIds: [dependent.body.id],
    }), 'RULE', 'FR-17');
    const removedDependency = await cmd(coordinator, 'TASK_SET_PREDECESSORS', { taskId: dependent.body.id, predecessorIds: [] });
    expect(removedDependency.response.status).toBe(200);

    const updated = await cmd(coordinator, 'TASK_UPDATE_DRAFT', {
      taskId: created.body.id,
      name: `Công việc đã sửa TC-16 ${suffix}`,
      referenceDocuments: 'KC-M-01 rev.3',
    });
    expect(updated.response.status).toBe(200);
    const updatedTask = await db.selectFrom('task').select(['name', 'reference_documents']).where('id', '=', String(created.body.id)).executeTakeFirstOrThrow();
    expect(updatedTask).toEqual({ name: `Công việc đã sửa TC-16 ${suffix}`, reference_documents: 'KC-M-01 rev.3' });

    const clone = await cmd<{ ok: true; ids?: number[]; data?: { ids?: number[] } }>(coordinator, 'TASK_CLONE', {
      taskId: created.body.id,
      areaIds: [...destinations.map((area) => Number(area.id)), createdArea.body.id],
    });
    expect(clone.response.status).toBe(200);
    const cloneIds = clone.body.ids ?? clone.body.data?.ids ?? [];
    expect(cloneIds).toHaveLength(3);
    const clones = await db.selectFrom('task').selectAll().where('id', 'in', cloneIds.map(String)).execute();
    expect(clones).toHaveLength(3);
    expect(clones.map((row) => row.status)).toEqual(['UNASSIGNED', 'UNASSIGNED', 'UNASSIGNED']);
    expect(clones.map((row) => row.area_id)).toEqual(expect.arrayContaining([...destinations.map((area) => area.id), String(createdArea.body.id)]));
    expect(clones.every((row) => row.work_type_id === String(workType!.id) && row.name === updatedTask.name)).toBe(true);
    expect(clones.every((row) => row.code.match(/-\d{3}$/))).toBe(true);
    const clonedAssignments = await db.selectFrom('crew_assignment').select('id').where('task_id', 'in', cloneIds.map(String)).execute();
    const clonedPredecessors = await db.selectFrom('task_predecessor').select('task_id').where('task_id', 'in', cloneIds.map(String)).execute();
    expect(clonedAssignments).toHaveLength(0);
    expect(clonedPredecessors).toHaveLength(0);
    await expectError(cmd(coordinator, 'TASK_CLONE', { taskId: created.body.id, areaIds: [outOfScopeArea.body.id] }), 'FORBIDDEN');

    const deleted = await cmd(coordinator, 'TASK_DELETE', { taskId: created.body.id });
    expect(deleted.response.status).toBe(200);
    expect(await db.selectFrom('task').select('id').where('id', '=', String(created.body.id)).execute()).toHaveLength(0);

    const assignedTask = await cmd<{ ok: true; id: number }>(coordinator, 'TASK_CREATE', { ...plan, name: `Công việc đã giao TC-16 ${suffix}` });
    const crew = await db
      .selectFrom('project_crew as pc')
      .innerJoin('crew', 'crew.id', 'pc.crew_id')
      .select('pc.crew_id as crewId')
      .where('pc.project_id', '=', String(projectId))
      .where('pc.left_on', 'is', null)
      .where('crew.status', '=', 'ACTIVE')
      .executeTakeFirstOrThrow();
    await withAction({ accountId: coordinator.accountId, actingRole: 'COORDINATOR' }, 'ASSIGN', async (trx) => {
      await trx.insertInto('crew_assignment').values({
        task_id: String(assignedTask.body.id),
        crew_id: crew.crewId,
        assigned_by: coordinator.accountId,
      }).execute();
    });
    await expectError(cmd(coordinator, 'TASK_DELETE', { taskId: assignedTask.body.id }), 'RULE', 'FR-16');
  });
});
