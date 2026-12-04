import { describe, expect, it } from 'vitest';
import { db } from '../db/kysely';
import { withAction } from '../db/withAction';
import { cmd, expectError, login, q, useTestDatabase } from './helpers';

useTestDatabase();

interface CatalogVersionRow {
  id: number;
  versionNo: number;
  status: 'DRAFT' | 'PENDING' | 'EFFECTIVE' | 'SUPERSEDED';
  draftedByName: string;
  issuedByName: string | null;
  issuedAt: string | null;
  supersededAt: string | null;
  taskCount: number;
  changeNote: string | null;
  returnReason: string | null;
}

interface CatalogVersionDetail {
  id: number;
  workTypeId: number;
  versionNo: number;
  status: CatalogVersionRow['status'];
  changeNote: string | null;
  returnReason: string | null;
  checklistItems: Array<{ id: number; group: string; content: string; isMandatory: boolean }>;
  inspectionPoints: Array<{
    id: number;
    name: string;
    timing: 'BEFORE' | 'AFTER';
    criteria: Array<{ id: number; content: string; methodTolerance: string | null }>;
  }>;
}

async function createTask(
  projectId: number,
  areaId: number,
  workTypeId: number,
  catalogVersionId: number,
  actorId: number,
  code: string,
): Promise<number> {
  return withAction({ accountId: actorId, actingRole: 'COORDINATOR' }, 'TASK_CREATE', async (trx) => {
    const task = await trx
      .insertInto('task')
      .values({
        project_id: String(projectId),
        area_id: String(areaId),
        work_type_id: String(workTypeId),
        catalog_version_id: String(catalogVersionId),
        code,
        name: `Công việc kiểm chứng ${code}`,
        planned_start_date: '2026-10-30',
        due_date: '2026-11-02',
        created_by: String(actorId),
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    return Number(task.id);
  });
}

describe('TC-14: Quản lý danh mục chất lượng (FR-14)', () => {
  it('soạn, gửi, trả về, ban hành và giữ nguyên phiên bản trên Công việc theo đúng quyền', async () => {
    const suffix = String(Date.now());
    const manager = await login('0900000002');
    const coordinator = await login('0900000003');
    const qc = await login('0900000005');
    const qcMobile = await login('0900000005', 'Vinacon2026', 'MOBILE');
    const project = await db.selectFrom('project').select('id').where('code', '=', 'NXA').executeTakeFirstOrThrow();
    const projectId = Number(project.id);

    const type = await cmd<{ ok: true; id: number }>(qc, 'WORK_TYPE_CREATE', {
      projectId,
      code: `T14-${suffix}`,
      name: 'Cốt thép móng kiểm tra',
    });
    expect(type.response.status).toBe(200);
    const workTypeId = type.body.id;

    await expectError(
      cmd(manager, 'CATALOG_DRAFT_CREATE', { workTypeId }),
      'FORBIDDEN',
    );
    await expectError(
      cmd(qcMobile, 'CATALOG_DRAFT_CREATE', { workTypeId }),
      'FORBIDDEN',
    );

    const draft = await cmd<{ ok: true; id: number }>(qc, 'CATALOG_DRAFT_CREATE', { workTypeId });
    expect(draft.response.status).toBe(200);
    const version1Id = draft.body.id;

    await cmd(qc, 'CATALOG_DRAFT_SAVE', {
      versionId: version1Id,
      changeNote: 'Ban hành lần đầu theo danh mục mẫu.',
      checklistItems: [{ group: 'SITE', content: 'Mặt bằng đã bàn giao', isMandatory: true }],
      inspectionPoints: [{
        name: 'Kiểm tra trước thi công',
        timing: 'BEFORE',
        criteria: [{ content: 'Cốt thép đúng vị trí', methodTolerance: 'Theo bản vẽ' }],
      }],
    });
    await expectError(cmd(qc, 'CATALOG_SUBMIT', { versionId: version1Id }), 'RULE', 'FR-14');

    const area = await db
      .selectFrom('area')
      .select('id')
      .where('project_id', '=', String(projectId))
      .where('code', '=', 'K1')
      .executeTakeFirstOrThrow();
    const areaId = Number(area.id);
    const version1Content = {
      checklistItems: [
        { group: 'SITE', content: 'Mặt bằng đã bàn giao', isMandatory: true },
        { group: 'SAFETY', content: 'Có biện pháp an toàn', isMandatory: true },
      ],
      inspectionPoints: [
        { name: 'Điểm dừng trước thi công', timing: 'BEFORE', criteria: [{ content: 'Đúng bản vẽ', methodTolerance: 'Theo hồ sơ' }] },
        { name: 'Kiểm tra sau thi công', timing: 'AFTER', criteria: [{ content: 'Kích thước đạt yêu cầu', methodTolerance: '±5 mm' }] },
      ],
    };
    const save1 = await cmd(qc, 'CATALOG_DRAFT_SAVE', {
      versionId: version1Id,
      changeNote: 'Ban hành lần đầu theo danh mục mẫu.',
      ...version1Content,
    });
    expect(save1.response.status).toBe(200);
    const detail1 = await q<CatalogVersionDetail>(qc, 'CATALOG_VERSION', { versionId: version1Id });
    expect(detail1.response.status).toBe(200);
    expect(detail1.body).toMatchObject({ versionNo: 1, status: 'DRAFT', changeNote: 'Ban hành lần đầu theo danh mục mẫu.' });
    expect(detail1.body.checklistItems.map(({ group }) => group)).toEqual(['SITE', 'SAFETY']);
    expect(detail1.body.inspectionPoints.map(({ timing }) => timing)).toEqual(['BEFORE', 'AFTER']);

    const submit1 = await cmd(qc, 'CATALOG_SUBMIT', { versionId: version1Id });
    expect(submit1.response.status).toBe(200);
    await expectError(cmd(qc, 'CATALOG_ISSUE', { versionId: version1Id }), 'FORBIDDEN');
    const issue1 = await cmd(manager, 'CATALOG_ISSUE', { versionId: version1Id });
    expect(issue1.response.status).toBe(200);

    const firstTaskId = await createTask(projectId, areaId, workTypeId, version1Id, coordinator.accountId, `TC14A-${suffix}`);
    expect(await db.selectFrom('task').select('catalog_version_id').where('id', '=', String(firstTaskId)).executeTakeFirstOrThrow())
      .toMatchObject({ catalog_version_id: String(version1Id) });

    const draft2 = await cmd<{ ok: true; id: number }>(qc, 'CATALOG_DRAFT_CREATE', {
      workTypeId,
      fromVersionId: version1Id,
    });
    expect(draft2.response.status).toBe(200);
    const version2Id = draft2.body.id;
    const copied = await q<CatalogVersionDetail>(qc, 'CATALOG_VERSION', { versionId: version2Id });
    expect(copied.body.versionNo).toBe(2);
    expect(copied.body.checklistItems.map(({ group, content, isMandatory }) => ({ group, content, isMandatory })))
      .toEqual(version1Content.checklistItems);
    expect(copied.body.inspectionPoints.map(({ name, timing, criteria }) => ({
      name,
      timing,
      criteria: criteria.map(({ content, methodTolerance }) => ({ content, methodTolerance })),
    }))).toEqual(version1Content.inspectionPoints);

    const weatherContent = {
      checklistItems: [{ group: 'SITE', content: 'Theo dõi thời tiết ngoài hiện trường', isMandatory: true }],
      inspectionPoints: version1Content.inspectionPoints,
    };
    await cmd(qc, 'CATALOG_DRAFT_SAVE', { versionId: version2Id, changeNote: 'Điều chỉnh lần 2', ...weatherContent });
    const submit2 = await cmd(qc, 'CATALOG_SUBMIT', { versionId: version2Id });
    expect(submit2.response.status).toBe(200);
    await expectError(cmd(qc, 'CATALOG_DRAFT_SAVE', { versionId: version2Id, ...weatherContent }), 'RULE', 'FR-14');
    const returnWithoutReason = await cmd(qc, 'CATALOG_RETURN', { versionId: version2Id, reason: '' });
    expect(returnWithoutReason.response.ok).toBe(false);
    const returnReason = 'Checklist có mục theo dõi thời tiết không phù hợp, cần chỉnh sửa.';
    const returned = await cmd(manager, 'CATALOG_RETURN', {
      versionId: version2Id,
      reason: returnReason,
    });
    expect(returned.response.status).toBe(200);
    const returnedDetail = await q<CatalogVersionDetail>(qc, 'CATALOG_VERSION', { versionId: version2Id });
    expect(returnedDetail.body.status).toBe('DRAFT');
    expect(returnedDetail.body.returnReason).toBe(returnReason);

    await cmd(qc, 'CATALOG_DRAFT_SAVE', {
      versionId: version2Id,
      changeNote: 'Đã bỏ mục theo dõi thời tiết không phù hợp.',
      ...version1Content,
    });
    const resubmit2 = await cmd(qc, 'CATALOG_SUBMIT', { versionId: version2Id });
    expect(resubmit2.response.status).toBe(200);
    const issue2 = await cmd(manager, 'CATALOG_ISSUE', { versionId: version2Id });
    expect(issue2.response.status).toBe(200);

    const history = await q<CatalogVersionRow[]>(qc, 'CATALOG_VERSIONS', { workTypeId });
    expect(history.response.status).toBe(200);
    expect(history.body.map(({ versionNo, status }) => ({ versionNo, status }))).toEqual([
      { versionNo: 2, status: 'EFFECTIVE' },
      { versionNo: 1, status: 'SUPERSEDED' },
    ]);
    const oldVersion = history.body.find(({ versionNo }) => versionNo === 1)!;
    const newVersion = history.body.find(({ versionNo }) => versionNo === 2)!;
    const drafter = await db.selectFrom('account').select('full_name').where('id', '=', String(qc.accountId)).executeTakeFirstOrThrow();
    const issuer = await db.selectFrom('account').select('full_name').where('id', '=', String(manager.accountId)).executeTakeFirstOrThrow();
    expect(oldVersion).toMatchObject({
      draftedByName: drafter.full_name,
      issuedByName: issuer.full_name,
      taskCount: 1,
    });
    expect(oldVersion.issuedAt).not.toBeNull();
    expect(oldVersion.supersededAt).toBe(newVersion.issuedAt);

    const supersededDetails = await q<CatalogVersionDetail>(qc, 'CATALOG_VERSION', { versionId: version1Id });
    expect(supersededDetails.body).toMatchObject({
      id: version1Id,
      status: 'SUPERSEDED',
      checklistItems: [
        { group: 'SITE', content: 'Mặt bằng đã bàn giao', isMandatory: true },
        { group: 'SAFETY', content: 'Có biện pháp an toàn', isMandatory: true },
      ],
      inspectionPoints: [{ name: 'Điểm dừng trước thi công' }, { name: 'Kiểm tra sau thi công' }],
    });

    const secondTaskId = await createTask(projectId, areaId, workTypeId, version2Id, coordinator.accountId, `TC14B-${suffix}`);
    expect(await db.selectFrom('task').select('catalog_version_id').where('id', '=', String(secondTaskId)).executeTakeFirstOrThrow())
      .toMatchObject({ catalog_version_id: String(version2Id) });
    const updatedHistory = await q<CatalogVersionRow[]>(qc, 'CATALOG_VERSIONS', { workTypeId });
    expect(updatedHistory.body.map(({ versionNo, taskCount }) => ({ versionNo, taskCount }))).toEqual([
      { versionNo: 2, taskCount: 1 },
      { versionNo: 1, taskCount: 1 },
    ]);

    const notifications = await db
      .selectFrom('notification')
      .select(['event_code', 'recipient_id'])
      .where('project_id', '=', String(projectId))
      .where('object_id', '=', String(version2Id))
      .execute();
    expect(notifications.map(({ event_code }) => event_code)).toEqual(expect.arrayContaining([
      'CATALOG_SUBMITTED',
      'CATALOG_RETURNED',
      'CATALOG_ISSUED',
    ]));

    const draft3 = await cmd<{ ok: true; id: number }>(qc, 'CATALOG_DRAFT_CREATE', { workTypeId });
    expect(draft3.response.status).toBe(200);
    const delete3 = await cmd(qc, 'CATALOG_DRAFT_DELETE', { versionId: draft3.body.id });
    expect(delete3.response.status).toBe(200);
    expect(await db.selectFrom('catalog_version').select('id').where('id', '=', String(draft3.body.id)).execute()).toHaveLength(0);
  });
});
