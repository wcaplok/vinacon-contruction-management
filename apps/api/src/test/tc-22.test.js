import { CHECKLIST_GROUPS } from '@vinacon/shared';
import { sql } from 'kysely';
import { describe, expect, it } from 'vitest';
import { db } from '../db/kysely';
import { withAction } from '../db/withAction';
import { cmd, expectError, login, q, useTestDatabase } from './helpers';
useTestDatabase();
describe('TC-22: Rà checklist điều kiện bắt đầu (FR-22)', () => {
    it('danh mục mẫu tuân thủ RL-20 (thuộc đúng 6 nhóm và không có mục thời tiết, máy móc)', async () => {
        const items = await db
            .selectFrom('checklist_item')
            .select(['id', 'item_group as group', 'content'])
            .execute();
        expect(items.length).toBeGreaterThan(0);
        for (const item of items) {
            expect(CHECKLIST_GROUPS).toContain(item.group);
            expect(item.content.toLowerCase()).not.toMatch(/thời tiết|mưa|bão|máy móc/);
        }
    });
    it('ghi kết quả từng mục theo sáu nhóm, lưu nhiều lần ghi audit_log và tính đúng TASK_START_BLOCKERS', async () => {
        const suffix = String(Date.now());
        const setup = await prepare(suffix);
        const predTaskId = await createTask(setup.coordinator, setup.areaId, setup.workTypeId, `Việc tiền nhiệm ${suffix}`, []);
        const taskId = await createTask(setup.coordinator, setup.areaId, setup.workTypeId, `Rà điều kiện ${suffix}`, [predTaskId]);
        await assign(setup.coordinator, taskId, setup.crew.id);
        expect((await cmd(setup.leader, 'TASK_ACCEPT', { taskId })).response.status).toBe(200);
        const [detailBefore, crewTasksBefore] = await Promise.all([
            q(setup.leader, 'TASK', { taskId }),
            q(setup.leader, 'MY_CREW_TASKS', { projectId: setup.projectId }),
        ]);
        expect(detailBefore.response.status).toBe(200);
        expect(detailBefore.body.allowedActions).toEqual(expect.arrayContaining([expect.objectContaining({ action: 'CHECKLIST', label: 'Rà điều kiện', screen: 'MH-M03', enabled: true })]));
        const cardBefore = crewTasksBefore.body.find((card) => card.id === taskId);
        expect(cardBefore?.actions).toEqual(expect.arrayContaining([expect.objectContaining({ action: 'CHECKLIST', label: 'Rà điều kiện', screen: 'MH-M03', enabled: true })]));
        const itemsByGroup = new Map();
        for (const item of detailBefore.body.checklist) {
            itemsByGroup.set(item.group, [...(itemsByGroup.get(item.group) ?? []), item]);
        }
        for (const group of CHECKLIST_GROUPS) {
            expect((itemsByGroup.get(group) ?? []).length).toBeGreaterThan(0);
        }
        const mandatorySafety = detailBefore.body.checklist.find((item) => item.group === 'SAFETY' && item.isMandatory);
        const mandatorySite = detailBefore.body.checklist.find((item) => item.group === 'SITE' && item.isMandatory);
        const optionalDoc = detailBefore.body.checklist.find((item) => item.group === 'DOCUMENT' && !item.isMandatory);
        expect(mandatorySafety).toBeDefined();
        expect(mandatorySite).toBeDefined();
        expect(optionalDoc).toBeDefined();
        const firstPayload = detailBefore.body.checklist.map((item) => {
            if (item.itemId === mandatorySafety.itemId) {
                return { checklistItemId: item.itemId, result: 'NOT_PASS', note: 'Chưa lắp rào chắn hố móng' };
            }
            if (item.itemId === optionalDoc.itemId) {
                return { checklistItemId: item.itemId, result: 'NOT_PASS', note: 'Bản in phụ lục đang photo' };
            }
            return { checklistItemId: item.itemId, result: 'PASS', note: `Đạt nhóm ${item.group}` };
        });
        const save1 = await cmd(setup.leader, 'CHECKLIST_SAVE', { taskId, items: firstPayload });
        expect(save1.response.status).toBe(200);
        const [detailAfter1, blockers1] = await Promise.all([
            q(setup.leader, 'TASK', { taskId }),
            q(setup.leader, 'TASK_START_BLOCKERS', { taskId }),
        ]);
        expect(detailAfter1.response.status).toBe(200);
        expect(blockers1.response.status).toBe(200);
        const savedSafety = detailAfter1.body.checklist.find((item) => item.itemId === mandatorySafety.itemId);
        expect(savedSafety).toMatchObject({ result: 'NOT_PASS', note: 'Chưa lắp rào chắn hố móng' });
        expect(savedSafety?.recordedAt).not.toBeNull();
        const checklistBlockers1 = blockers1.body.filter((blocker) => blocker.kind === 'CHECKLIST');
        expect(checklistBlockers1).toHaveLength(1);
        expect(checklistBlockers1[0]).toMatchObject({
            kind: 'CHECKLIST',
            refId: mandatorySafety.itemId,
            description: `An toàn – ${mandatorySafety.content}: Chưa đạt`,
            todo: 'Rà lại điều kiện hoặc xin ngoại lệ (trừ mục an toàn)',
            screen: 'MH-M03',
        });
        expect(blockers1.body.some((blocker) => blocker.kind === 'CHECKLIST' && blocker.refId === optionalDoc.itemId)).toBe(false);
        expect(blockers1.body).toEqual(expect.arrayContaining([
            expect.objectContaining({
                kind: 'PREDECESSOR',
                refId: predTaskId,
                todo: 'Chờ việc tiền nhiệm Hoàn tất, hoặc xin ngoại lệ khi việc đó đã Thi công xong',
                screen: 'MH-M02',
            }),
            expect.objectContaining({
                kind: 'BEFORE_POINT',
                todo: 'Yêu cầu QC kiểm mốc',
                screen: 'MH-M03',
            }),
        ]));
        const save2 = await cmd(setup.leader, 'CHECKLIST_SAVE', {
            taskId,
            items: [
                { checklistItemId: mandatorySafety.itemId, result: 'PASS', note: 'Đã lắp đủ rào chắn và biển báo' },
            ],
        });
        expect(save2.response.status).toBe(200);
        const [blockers2, resultCount, auditLogs] = await Promise.all([
            q(setup.leader, 'TASK_START_BLOCKERS', { taskId }),
            db
                .selectFrom('checklist_result')
                .select((eb) => eb.fn.countAll().as('count'))
                .where('task_id', '=', String(taskId))
                .executeTakeFirstOrThrow(),
            db
                .selectFrom('audit_log')
                .select(['id', 'action', 'object_type as objectType'])
                .where('object_type', '=', 'checklist_result')
                .where('action', '=', 'CHECKLIST')
                .where('actor_id', '=', String(setup.leader.accountId))
                .execute(),
        ]);
        expect(Number(resultCount.count)).toBe(detailBefore.body.checklist.length);
        expect(blockers2.body.filter((blocker) => blocker.kind === 'CHECKLIST')).toHaveLength(0);
        expect(auditLogs.length).toBeGreaterThanOrEqual(detailBefore.body.checklist.length + 1);
    });
    it('bảo toàn waived_by_exception_id khi lưu lại checklist và chặn khi khác trạng thái ACCEPTED hoặc sai quyền', async () => {
        const suffix = String(Date.now());
        const setup = await prepare(suffix);
        const taskId = await createTask(setup.coordinator, setup.areaId, setup.workTypeId, `Bảo toàn miễn & chặn ${suffix}`, []);
        await assign(setup.coordinator, taskId, setup.crew.id);
        const detailAwaiting = await q(setup.leader, 'TASK', { taskId });
        const siteItem = detailAwaiting.body.checklist.find((item) => item.group === 'SITE' && item.isMandatory);
        await expectError(cmd(setup.leader, 'CHECKLIST_SAVE', {
            taskId,
            items: [{ checklistItemId: siteItem.itemId, result: 'PASS' }],
        }), 'RULE', 'FR-22');
        expect((await cmd(setup.leader, 'TASK_ACCEPT', { taskId })).response.status).toBe(200);
        await expectError(cmd(setup.otherLeader, 'CHECKLIST_SAVE', {
            taskId,
            items: [{ checklistItemId: siteItem.itemId, result: 'PASS' }],
        }), 'FORBIDDEN');
        await expectError(cmd(setup.leader, 'CHECKLIST_SAVE', {
            taskId,
            items: [{ checklistItemId: 99999999, result: 'PASS' }],
        }), 'RULE', 'FR-22');
        expect((await cmd(setup.leader, 'CHECKLIST_SAVE', {
            taskId,
            items: [{ checklistItemId: siteItem.itemId, result: 'NOT_PASS', note: 'Chưa dọn xong góc tập kết' }],
        })).response.status).toBe(200);
        const assignment = await db
            .selectFrom('crew_assignment')
            .select('id')
            .where('task_id', '=', String(taskId))
            .where('revoked_at', 'is', null)
            .executeTakeFirstOrThrow();
        const exceptionId = await withAction({ accountId: setup.leader.accountId, actingRole: 'CREW_LEADER' }, 'EXCEPTION_REQUEST', async (trx) => {
            const ex = await trx
                .insertInto('start_exception')
                .values({
                task_id: String(taskId),
                assignment_id: assignment.id,
                requested_by: String(setup.leader.accountId),
                reason: 'Xin miễn tạm thời mục mặt bằng',
                risk: 'Vướng nhẹ lối đi phụ',
                mitigation: 'Bố trí người hướng dẫn',
            })
                .returning('id')
                .executeTakeFirstOrThrow();
            await trx
                .insertInto('start_exception_item')
                .values({ exception_id: ex.id, checklist_item_id: String(siteItem.itemId) })
                .execute();
            return Number(ex.id);
        });
        await withAction({ accountId: setup.manager.accountId, actingRole: 'PROJECT_MANAGER' }, 'APPROVE_EXCEPTION', async (trx) => {
            await trx
                .updateTable('start_exception')
                .set({ status: 'APPROVED', decided_by: String(setup.manager.accountId), decided_at: sql `now()` })
                .where('id', '=', String(exceptionId))
                .execute();
            await trx
                .updateTable('checklist_result')
                .set({ waived_by_exception_id: String(exceptionId) })
                .where('task_id', '=', String(taskId))
                .where('checklist_item_id', '=', String(siteItem.itemId))
                .execute();
        });
        const saveAgain = await cmd(setup.leader, 'CHECKLIST_SAVE', {
            taskId,
            items: [{ checklistItemId: siteItem.itemId, result: 'NOT_PASS', note: 'Ghi chú bổ sung sau khi được miễn' }],
        });
        expect(saveAgain.response.status).toBe(200);
        const rowAfter = await db
            .selectFrom('checklist_result')
            .select(['result', 'waived_by_exception_id as waivedByExceptionId', 'note'])
            .where('task_id', '=', String(taskId))
            .where('checklist_item_id', '=', String(siteItem.itemId))
            .executeTakeFirstOrThrow();
        expect(rowAfter).toMatchObject({
            result: 'NOT_PASS',
            waivedByExceptionId: String(exceptionId),
            note: 'Ghi chú bổ sung sau khi được miễn',
        });
    });
});
async function prepare(suffix) {
    const projectId = 1;
    const manager = await login('0900000002');
    const coordinator = await login('0900000003');
    const qc = await login('0900000005');
    const leader = await login('0900000011', 'Vinacon2026', 'MOBILE');
    const otherLeader = await login('0900000013', 'Vinacon2026', 'MOBILE');
    const area = await db
        .selectFrom('area')
        .select('id')
        .where('project_id', '=', String(projectId))
        .where('code', '=', 'K1')
        .executeTakeFirstOrThrow();
    const members = await q(manager, 'PROJECT_MEMBERS', { projectId });
    const coordinatorMember = members.body.find((member) => member.accountId === coordinator.accountId && member.role === 'COORDINATOR');
    expect(coordinatorMember).toBeDefined();
    await cmd(manager, 'MEMBER_SET_AREAS', { memberId: coordinatorMember.memberId, areaIds: [Number(area.id)] });
    const workTypeRes = await cmd(qc, 'WORK_TYPE_CREATE', {
        projectId,
        code: `TC22-${suffix}`,
        name: 'Loại công việc kiểm chứng rà điều kiện FR-22',
    });
    expect(workTypeRes.response.status).toBe(200);
    const draftRes = await cmd(qc, 'CATALOG_DRAFT_CREATE', { workTypeId: workTypeRes.body.id });
    expect(draftRes.response.status).toBe(200);
    expect((await cmd(qc, 'CATALOG_DRAFT_SAVE', {
        versionId: draftRes.body.id,
        changeNote: 'Đủ 6 nhóm checklist và mốc BEFORE phục vụ TC-22',
        checklistItems: [
            { group: 'SITE', content: 'Mặt bằng đã bàn giao sạch', isMandatory: true },
            { group: 'MATERIAL', content: 'Vật tư tập kết đúng chủng loại', isMandatory: true },
            { group: 'LABOR', content: 'Đủ nhân lực Tổ thi công', isMandatory: true },
            { group: 'PREDECESSOR', content: 'Đã kiểm tra tim cốt từ việc trước', isMandatory: true },
            { group: 'DOCUMENT', content: 'Có bản vẽ thi công tại chỗ', isMandatory: true },
            { group: 'DOCUMENT', content: 'Sổ tay hướng dẫn phụ trợ', isMandatory: false },
            { group: 'SAFETY', content: 'Hố đào có rào chắn và biển báo', isMandatory: true },
        ],
        inspectionPoints: [
            { name: 'Kiểm cốt thép trước khi đổ bê tông', timing: 'BEFORE', criteria: [{ content: 'Đúng khoảng cách thép', methodTolerance: '±5 mm' }] },
            { name: 'Kiểm bề mặt sau thi công', timing: 'AFTER', criteria: [{ content: 'Phẳng, không rỗ', methodTolerance: 'Thước 2m' }] },
        ],
    })).response.status).toBe(200);
    expect((await cmd(qc, 'CATALOG_SUBMIT', { versionId: draftRes.body.id })).response.status).toBe(200);
    expect((await cmd(manager, 'CATALOG_ISSUE', { versionId: draftRes.body.id })).response.status).toBe(200);
    const crewRow = await db
        .selectFrom('project_crew as projectCrew')
        .innerJoin('crew', 'crew.id', 'projectCrew.crew_id')
        .innerJoin('crew_member as crewMember', (join) => join.onRef('crewMember.crew_id', '=', 'crew.id').on('crewMember.role', '=', 'LEADER').on('crewMember.valid_to', 'is', null))
        .select(['crew.id as id', 'crew.code as code', 'crew.name as name', 'crewMember.account_id as leaderAccountId'])
        .where('projectCrew.project_id', '=', String(projectId))
        .where('projectCrew.left_on', 'is', null)
        .where('crew.status', '=', 'ACTIVE')
        .where('crewMember.account_id', '=', String(leader.accountId))
        .executeTakeFirstOrThrow();
    return {
        projectId,
        manager,
        coordinator,
        leader,
        otherLeader,
        areaId: Number(area.id),
        workTypeId: workTypeRes.body.id,
        crew: {
            id: Number(crewRow.id),
            code: crewRow.code,
            name: crewRow.name,
            leaderAccountId: Number(crewRow.leaderAccountId),
        },
    };
}
async function createTask(coordinator, areaId, workTypeId, name, predecessorIds) {
    const result = await cmd(coordinator, 'TASK_CREATE', {
        projectId: 1,
        areaId,
        workTypeId,
        name,
        plannedStartDate: '2026-11-02',
        dueDate: '2026-11-06',
        plannedQuantity: 4.2,
        unit: 'tấn',
        predecessorIds,
    });
    expect(result.response.status).toBe(200);
    return result.body.id;
}
async function assign(coordinator, taskId, crewId) {
    expect((await cmd(coordinator, 'TASK_ASSIGN', { taskIds: [taskId], crewId })).response.status).toBe(200);
}
