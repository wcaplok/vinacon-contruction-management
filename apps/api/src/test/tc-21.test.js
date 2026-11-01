import { describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { db } from '../db/kysely';
import { withAction } from '../db/withAction';
import { cmd, expectError, login, q, useTestDatabase } from './helpers';
useTestDatabase();
describe('TC-21: Xét yêu cầu xem xét, thu hồi và đổi Tổ (FR-21)', () => {
    it('liệt kê theo trạng thái, giữ phân công trên Mobile và đổi lịch trên Web', async () => {
        const suffix = String(Date.now());
        const setup = await prepare(suffix);
        const taskId = await createTask(setup.coordinator, setup.areaId, setup.workType.id, `Giữ phân công ${suffix}`);
        await assign(setup.coordinator, taskId, setup.oldCrew.id);
        const reviewRequestId = await requestReview(setup.oldLeader, taskId);
        const pendingRows = await q(setup.coordinator, 'REVIEW_REQUESTS', { projectId: setup.projectId });
        expect(pendingRows.response.status).toBe(200);
        expect(pendingRows.body).toEqual(expect.arrayContaining([expect.objectContaining({ id: reviewRequestId, taskId, status: 'PENDING' })]));
        await expectError(cmd(setup.coordinatorMobile, 'REVIEW_REQUEST_DECIDE', {
            reviewRequestId,
            decision: 'KEEP',
            response: '',
        }), 'VALIDATION');
        await expectError(cmd(setup.coordinatorMobile, 'REVIEW_REQUEST_DECIDE', {
            reviewRequestId,
            decision: 'RESCHEDULE',
            response: 'Lùi lịch chờ mặt bằng',
            plannedStartDate: '2026-11-04',
            dueDate: '2026-11-08',
        }), 'FORBIDDEN');
        await expectError(cmd(setup.coordinatorMobile, 'REVIEW_REQUEST_DECIDE', {
            reviewRequestId,
            decision: 'REVOKE',
            response: 'Chuyển sang Tổ khác',
        }), 'FORBIDDEN');
        const before = await db.selectFrom('crew_assignment')
            .select(['id', 'crew_id as crewId'])
            .where('task_id', '=', String(taskId))
            .where('revoked_at', 'is', null)
            .executeTakeFirstOrThrow();
        expect((await cmd(setup.coordinatorMobile, 'REVIEW_REQUEST_DECIDE', {
            reviewRequestId,
            decision: 'KEEP',
            response: 'Đã điều chỉnh nhân lực để giữ lịch hiện tại',
        })).response.status).toBe(200);
        const [keptTask, keptReview, keptAssignment] = await Promise.all([
            db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow(),
            db.selectFrom('review_request').select(['status', 'decision', 'response']).where('id', '=', String(reviewRequestId)).executeTakeFirstOrThrow(),
            db.selectFrom('crew_assignment').select(['id', 'crew_id as crewId', 'revoked_at as revokedAt']).where('task_id', '=', String(taskId)).where('revoked_at', 'is', null).executeTakeFirstOrThrow(),
        ]);
        expect(keptTask.status).toBe('AWAITING_ACCEPTANCE');
        expect(keptReview).toMatchObject({ status: 'DECIDED', decision: 'KEEP', response: 'Đã điều chỉnh nhân lực để giữ lịch hiện tại' });
        expect(keptAssignment).toMatchObject({ id: before.id, crewId: before.crewId, revokedAt: null });
        const keepNotifications = await db.selectFrom('notification')
            .select(['recipient_id as recipientId', 'event_code as eventCode', 'object_type as objectType', 'object_id as objectId', 'content', 'needs_push as needsPush'])
            .where('event_code', '=', 'REVIEW_DECIDED')
            .where('object_id', '=', String(taskId))
            .execute();
        expect(keepNotifications).toHaveLength(1);
        expect(keepNotifications[0]).toMatchObject({ recipientId: String(setup.oldLeader.accountId), objectType: 'task', objectId: String(taskId), needsPush: true });
        expect(keepNotifications[0]?.content).toContain('Giữ phân công');
        const rescheduleTaskId = await createTask(setup.coordinator, setup.areaId, setup.workType.id, `Đổi lịch ${suffix}`);
        await assign(setup.coordinator, rescheduleTaskId, setup.oldCrew.id);
        const rescheduleRequestId = await requestReview(setup.oldLeader, rescheduleTaskId);
        expect((await cmd(setup.coordinator, 'REVIEW_REQUEST_DECIDE', {
            reviewRequestId: rescheduleRequestId,
            decision: 'RESCHEDULE',
            plannedStartDate: '2026-11-05',
            dueDate: '2026-11-10',
            response: 'Lùi lịch để chờ bàn giao mặt bằng',
        })).response.status).toBe(200);
        const rescheduledTask = await db.selectFrom('task').select(['planned_start_date as plannedStartDate', 'due_date as dueDate']).where('id', '=', String(rescheduleTaskId)).executeTakeFirstOrThrow();
        expect(dateKey(rescheduledTask.plannedStartDate)).toBe('2026-11-05');
        expect(dateKey(rescheduledTask.dueDate)).toBe('2026-11-10');
        expect(await db.selectFrom('audit_log').select('id').where('object_type', '=', 'task').where('object_id', '=', String(rescheduleTaskId)).where('action', '=', 'TASK_CHANGE_PLAN').execute()).not.toHaveLength(0);
        expect(await db.selectFrom('notification').select('id').where('event_code', '=', 'TASK_PLAN_CHANGED').where('object_id', '=', String(rescheduleTaskId)).execute()).not.toHaveLength(0);
        const decidedRows = await q(setup.coordinator, 'REVIEW_REQUESTS', { projectId: setup.projectId, status: 'DECIDED' });
        expect(decidedRows.body).toEqual(expect.arrayContaining([
            expect.objectContaining({ id: reviewRequestId, status: 'DECIDED' }),
            expect.objectContaining({ id: rescheduleRequestId, status: 'DECIDED' }),
        ]));
    });
    it('thu hồi dọn yêu cầu chờ, checklist, ngoại lệ, yêu cầu kiểm và bàn giao vướng mắc; giao được Tổ mới', async () => {
        const suffix = String(Date.now());
        const setup = await prepare(suffix);
        const taskId = await createTask(setup.coordinator, setup.areaId, setup.cleanupWorkType.id, `Thu hồi ${suffix}`);
        await assign(setup.coordinator, taskId, setup.oldCrew.id);
        expect((await cmd(setup.oldLeader, 'TASK_ACCEPT', { taskId })).response.status).toBe(200);
        const reviewRequestId = await requestReview(setup.oldLeader, taskId);
        const checklistItems = await db.selectFrom('task')
            .innerJoin('checklist_item as item', 'item.version_id', 'task.catalog_version_id')
            .select(['item.id as itemId', 'item.item_group as itemGroup'])
            .where('task.id', '=', String(taskId))
            .orderBy('item.sort_order')
            .execute();
        const waivableItem = checklistItems.find((item) => item.itemGroup !== 'SAFETY');
        expect(waivableItem).toBeDefined();
        const assignment = await db.selectFrom('crew_assignment').select('id').where('task_id', '=', String(taskId)).where('revoked_at', 'is', null).executeTakeFirstOrThrow();
        const approvedExceptionId = await createException(setup.oldLeader, setup.manager.accountId, taskId, Number(assignment.id), Number(waivableItem.itemId), `Đã duyệt ${suffix}`);
        const pendingExceptionId = await createPendingException(setup.oldLeader, taskId, Number(assignment.id), Number(waivableItem.itemId), `Đang chờ ${suffix}`);
        await withAction({ accountId: setup.oldLeader.accountId, actingRole: 'CREW_LEADER' }, 'CHECKLIST', async (trx) => {
            for (const item of checklistItems) {
                await trx.insertInto('checklist_result').values({
                    task_id: String(taskId),
                    checklist_item_id: String(item.itemId),
                    version_id: String(setup.cleanupWorkType.effectiveVersionId),
                    result: 'PASS',
                    ...(Number(item.itemId) === Number(waivableItem.itemId) ? { waived_by_exception_id: String(approvedExceptionId) } : {}),
                    recorded_by: String(setup.oldLeader.accountId),
                    recorded_at: sql `now()`,
                }).execute();
            }
        });
        const beforePoints = await db.selectFrom('inspection_point')
            .select(['id', 'timing'])
            .where('version_id', '=', String(setup.cleanupWorkType.effectiveVersionId))
            .where('timing', '=', 'BEFORE')
            .orderBy('sort_order')
            .execute();
        expect(beforePoints.length).toBeGreaterThanOrEqual(2);
        const qc = await login('0900000004');
        const completedRequestId = await createInspectionRequest(qc, taskId, Number(setup.cleanupWorkType.effectiveVersionId), Number(beforePoints[0].id), 'BEFORE');
        await recordPassInspection(qc, taskId, Number(beforePoints[0].id), Number(setup.oldCrew.id), completedRequestId);
        const pendingInspectionRequestId = await createInspectionRequest(setup.oldLeader, taskId, Number(setup.cleanupWorkType.effectiveVersionId), Number(beforePoints[1].id), 'BEFORE');
        const issueId = await withAction({ accountId: setup.oldLeader.accountId, actingRole: 'CREW_LEADER' }, 'ISSUE_CREATE', async (trx) => {
            const issue = await trx.insertInto('issue').values({
                task_id: String(taskId),
                crew_id: String(setup.oldCrew.id),
                category: 'LABOR',
                level: 'CREW',
                content: `Thiếu nhân lực cần Điều phối hỗ trợ ${suffix}`,
                reporter_id: String(setup.oldLeader.accountId),
                handler_id: String(setup.oldLeader.accountId),
                recorded_at: new Date(),
            }).returning('id').executeTakeFirstOrThrow();
            return Number(issue.id);
        });
        await expectError(cmd(setup.coordinator, 'TASK_REVOKE', { taskId }), 'VALIDATION');
        expect((await cmd(setup.coordinator, 'TASK_REVOKE', { taskId, reason: 'Tổ cốt thép đang kẹt tiến độ ở khu vực khác' })).response.status).toBe(200);
        const [revokedTask, oldAssignment, review, pendingException, approvedException, inspectionRequest, checklist, inspection, issue] = await Promise.all([
            db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow(),
            db.selectFrom('crew_assignment').select(['revoked_at as revokedAt', 'revoked_by as revokedBy', 'revoke_reason as revokeReason']).where('task_id', '=', String(taskId)).where('id', '=', assignment.id).executeTakeFirstOrThrow(),
            db.selectFrom('review_request').select(['status', 'withdraw_reason as withdrawReason']).where('id', '=', String(reviewRequestId)).executeTakeFirstOrThrow(),
            db.selectFrom('start_exception').select(['status', 'close_reason as closeReason', 'closed_at as closedAt']).where('id', '=', String(pendingExceptionId)).executeTakeFirstOrThrow(),
            db.selectFrom('start_exception').select(['status', 'close_reason as closeReason', 'closed_at as closedAt']).where('id', '=', String(approvedExceptionId)).executeTakeFirstOrThrow(),
            db.selectFrom('inspection_request').select(['status', 'withdraw_reason as withdrawReason', 'closed_at as closedAt']).where('id', '=', String(pendingInspectionRequestId)).executeTakeFirstOrThrow(),
            db.selectFrom('checklist_result').select(['result', 'waived_by_exception_id as waivedByExceptionId', 'recorded_by as recordedBy']).where('task_id', '=', String(taskId)).execute(),
            db.selectFrom('inspection').select(['conclusion', 'apply_status as applyStatus']).where('task_id', '=', String(taskId)).where('request_id', '=', String(completedRequestId)).executeTakeFirstOrThrow(),
            db.selectFrom('issue').select(['level', 'handler_id as handlerId', 'escalation_count as escalationCount']).where('id', '=', String(issueId)).executeTakeFirstOrThrow(),
        ]);
        expect(revokedTask.status).toBe('UNASSIGNED');
        expect(oldAssignment).toMatchObject({ revokedBy: String(setup.coordinator.accountId), revokeReason: 'Tổ cốt thép đang kẹt tiến độ ở khu vực khác' });
        expect(oldAssignment.revokedAt).not.toBeNull();
        expect(review).toMatchObject({ status: 'WITHDRAWN', withdrawReason: 'Thu hồi Công việc: Tổ cốt thép đang kẹt tiến độ ở khu vực khác' });
        expect(pendingException).toMatchObject({ status: 'WITHDRAWN', closeReason: 'Thu hồi Công việc: Tổ cốt thép đang kẹt tiến độ ở khu vực khác' });
        expect(pendingException.closedAt).not.toBeNull();
        expect(approvedException).toMatchObject({ status: 'EXPIRED', closeReason: 'Thu hồi Công việc: Tổ cốt thép đang kẹt tiến độ ở khu vực khác' });
        expect(approvedException.closedAt).not.toBeNull();
        expect(inspectionRequest).toMatchObject({ status: 'WITHDRAWN', withdrawReason: 'Thu hồi Công việc: Tổ cốt thép đang kẹt tiến độ ở khu vực khác' });
        expect(inspectionRequest.closedAt).not.toBeNull();
        expect(checklist.length).toBeGreaterThan(0);
        expect(checklist.every((item) => item.result === 'NOT_PASS' && item.waivedByExceptionId === null && item.recordedBy === String(setup.coordinator.accountId))).toBe(true);
        expect(inspection).toMatchObject({ conclusion: 'PASS', applyStatus: 'APPLIED' });
        expect(issue).toMatchObject({ level: 'COORDINATION', handlerId: String(setup.coordinator.accountId), escalationCount: 1 });
        const escalationNotifications = await db.selectFrom('notification').select(['recipient_id as recipientId', 'content']).where('event_code', '=', 'ISSUE_ESCALATED').where('object_id', '=', String(issueId)).execute();
        expect(escalationNotifications.map((item) => Number(item.recipientId))).toEqual(expect.arrayContaining([setup.coordinator.accountId, setup.oldLeader.accountId]));
        expect(await db.selectFrom('notification').select('id').where('event_code', '=', 'TASK_REVOKED').where('object_id', '=', String(taskId)).where('recipient_id', '=', String(setup.oldLeader.accountId)).execute()).toHaveLength(1);
        const rights = await db.selectFrom('issue').select('id').where('id', '=', String(issueId)).executeTakeFirstOrThrow();
        expect(rights.id).toBe(String(issueId));
        const replacementTaskId = await createTask(setup.coordinator, setup.areaId, setup.workType.id, `Đổi Tổ ${suffix}`);
        await assign(setup.coordinator, replacementTaskId, setup.oldCrew.id);
        const replacementRequestId = await requestReview(setup.oldLeader, replacementTaskId);
        expect((await cmd(setup.coordinator, 'REVIEW_REQUEST_DECIDE', {
            reviewRequestId: replacementRequestId,
            decision: 'REVOKE',
            response: 'Chuyển Công việc sang Tổ khác để bảo đảm tiến độ',
            newCrewId: setup.newCrew.id,
        })).response.status).toBe(200);
        const [replacementStatus, assignments] = await Promise.all([
            db.selectFrom('task').select('status').where('id', '=', String(replacementTaskId)).executeTakeFirstOrThrow(),
            db.selectFrom('crew_assignment').select(['crew_id as crewId', 'revoked_at as revokedAt']).where('task_id', '=', String(replacementTaskId)).orderBy('id').execute(),
        ]);
        expect(replacementStatus.status).toBe('AWAITING_ACCEPTANCE');
        expect(assignments).toHaveLength(2);
        expect(assignments[0]).toMatchObject({ crewId: String(setup.oldCrew.id) });
        expect(assignments[0]?.revokedAt).not.toBeNull();
        expect(assignments[1]).toMatchObject({ crewId: String(setup.newCrew.id), revokedAt: null });
        expect(await db.selectFrom('notification').select('id').where('event_code', '=', 'TASK_ASSIGNED').where('object_id', '=', String(replacementTaskId)).where('recipient_id', '=', String(setup.newLeader.accountId)).execute()).toHaveLength(1);
        expect(await db.selectFrom('notification').select('id').where('event_code', '=', 'REVIEW_DECIDED').where('object_id', '=', String(replacementTaskId)).where('recipient_id', '=', String(setup.oldLeader.accountId)).execute()).toHaveLength(1);
    });
});
async function prepare(suffix) {
    const projectId = 1;
    const manager = await login('0900000002');
    const coordinator = await login('0900000003');
    const coordinatorMobile = await login('0900000003', 'Vinacon2026', 'MOBILE');
    const qc = await login('0900000005');
    const oldLeader = await login('0900000011', 'Vinacon2026', 'MOBILE');
    const newLeader = await login('0900000013', 'Vinacon2026', 'MOBILE');
    const area = await db.selectFrom('area').select('id').where('project_id', '=', String(projectId)).where('code', '=', 'K1').executeTakeFirstOrThrow();
    const members = await q(manager, 'PROJECT_MEMBERS', { projectId });
    const coordinatorMember = members.body.find((member) => member.accountId === coordinator.accountId && member.role === 'COORDINATOR');
    expect(coordinatorMember).toBeDefined();
    await cmd(manager, 'MEMBER_SET_AREAS', { memberId: coordinatorMember.memberId, areaIds: [Number(area.id)] });
    const workTypes = await q(manager, 'WORK_TYPES', { projectId, onlyUsable: true });
    const workType = workTypes.body.find((item) => item.code === 'LCV-02');
    expect(workType?.effectiveVersionId).toBeTruthy();
    const cleanupType = await cmd(qc, 'WORK_TYPE_CREATE', {
        projectId,
        code: `TC21-${suffix}`,
        name: 'Loại công việc kiểm chứng thu hồi FR-21',
    });
    expect(cleanupType.response.status).toBe(200);
    const draft = await cmd(qc, 'CATALOG_DRAFT_CREATE', { workTypeId: cleanupType.body.id });
    expect(draft.response.status).toBe(200);
    const saved = await cmd(qc, 'CATALOG_DRAFT_SAVE', {
        versionId: draft.body.id,
        changeNote: 'Danh mục phục vụ TC-21',
        checklistItems: [
            { group: 'SITE', content: 'Mặt bằng sẵn sàng', isMandatory: true },
            { group: 'SAFETY', content: 'Điều kiện an toàn đầy đủ', isMandatory: true },
        ],
        inspectionPoints: [
            { name: 'Kiểm tra trước thi công 1', timing: 'BEFORE', criteria: [{ content: 'Đúng hồ sơ', methodTolerance: 'Theo bản vẽ' }] },
            { name: 'Kiểm tra trước thi công 2', timing: 'BEFORE', criteria: [{ content: 'Đủ điều kiện', methodTolerance: 'Theo biện pháp thi công' }] },
            { name: 'Kiểm tra sau thi công', timing: 'AFTER', criteria: [{ content: 'Đạt chất lượng', methodTolerance: 'Theo hồ sơ' }] },
        ],
    });
    expect(saved.response.status).toBe(200);
    const submitted = await cmd(qc, 'CATALOG_SUBMIT', { versionId: draft.body.id });
    expect(submitted.response.status).toBe(200);
    const issued = await cmd(manager, 'CATALOG_ISSUE', { versionId: draft.body.id });
    expect(issued.response.status).toBe(200);
    const cleanupWorkType = { id: cleanupType.body.id, code: `TC21-${suffix}`, effectiveVersionId: draft.body.id };
    const loadCrewForLeader = async (leader) => {
        const row = await db.selectFrom('project_crew as projectCrew')
            .innerJoin('crew', 'crew.id', 'projectCrew.crew_id')
            .innerJoin('crew_member as crewMember', (join) => join.onRef('crewMember.crew_id', '=', 'crew.id').on('crewMember.role', '=', 'LEADER').on('crewMember.valid_to', 'is', null))
            .select(['crew.id as id', 'crew.code as code', 'crew.name as name', 'crewMember.account_id as leaderAccountId'])
            .where('projectCrew.project_id', '=', String(projectId))
            .where('projectCrew.left_on', 'is', null)
            .where('crew.status', '=', 'ACTIVE')
            .where('crewMember.account_id', '=', String(leader.accountId))
            .executeTakeFirstOrThrow();
        return { id: Number(row.id), code: row.code, name: row.name, leaderAccountId: Number(row.leaderAccountId) };
    };
    const [oldCrew, newCrew] = await Promise.all([loadCrewForLeader(oldLeader), loadCrewForLeader(newLeader)]);
    const selectedCleanupWorkType = cleanupWorkType;
    const selectedBeforePoints = await db.selectFrom('inspection_point')
        .select('id')
        .where('version_id', '=', String(selectedCleanupWorkType.effectiveVersionId))
        .where('timing', '=', 'BEFORE')
        .execute();
    expect(selectedBeforePoints.length).toBeGreaterThanOrEqual(2);
    return {
        projectId,
        manager,
        coordinator,
        coordinatorMobile,
        oldLeader,
        newLeader,
        areaId: Number(area.id),
        workType: workType,
        cleanupWorkType: selectedCleanupWorkType,
        oldCrew,
        newCrew,
        suffix,
    };
}
async function createTask(coordinator, areaId, workTypeId, name) {
    const result = await cmd(coordinator, 'TASK_CREATE', {
        projectId: 1,
        areaId,
        workTypeId,
        name,
        plannedStartDate: '2026-11-02',
        dueDate: '2026-11-06',
        plannedQuantity: 3.4,
        unit: 'tấn',
        predecessorIds: [],
    });
    expect(result.response.status).toBe(200);
    return result.body.id;
}
async function assign(coordinator, taskId, crewId) {
    expect((await cmd(coordinator, 'TASK_ASSIGN', { taskIds: [taskId], crewId })).response.status).toBe(200);
}
async function requestReview(leader, taskId) {
    const result = await cmd(leader, 'REVIEW_REQUEST_CREATE', {
        taskId,
        reasonCode: 'OVERLOADED',
        proposal: 'CHANGE_CREW',
        note: 'Cần Điều phối xem xét lại tải của Tổ',
    });
    expect(result.response.status).toBe(200);
    return result.body.id;
}
async function createPendingException(leader, taskId, assignmentId, checklistItemId, reason) {
    return withAction({ accountId: leader.accountId, actingRole: 'CREW_LEADER' }, 'EXCEPTION_REQUEST', async (trx) => {
        const row = await trx.insertInto('start_exception').values({
            task_id: String(taskId),
            assignment_id: String(assignmentId),
            requested_by: String(leader.accountId),
            reason,
            risk: 'Có thể ảnh hưởng điều kiện bắt đầu',
            mitigation: 'Bổ sung người kiểm soát trước khi thi công',
        }).returning('id').executeTakeFirstOrThrow();
        await trx.insertInto('start_exception_item').values({ exception_id: row.id, checklist_item_id: String(checklistItemId) }).execute();
        return Number(row.id);
    });
}
async function createException(leader, managerId, taskId, assignmentId, checklistItemId, reason) {
    const id = await createPendingException(leader, taskId, assignmentId, checklistItemId, reason);
    await withAction({ accountId: managerId, actingRole: 'PROJECT_MANAGER' }, 'EXCEPTION_DECIDE', async (trx) => {
        await trx.updateTable('start_exception').set({
            status: 'APPROVED',
            decided_by: String(managerId),
            decided_at: sql `now()`,
        }).where('id', '=', String(id)).execute();
    });
    return id;
}
async function createInspectionRequest(actor, taskId, versionId, pointId, requestType) {
    return withAction({ accountId: actor.accountId, actingRole: actor.channel === 'MOBILE' ? 'CREW_LEADER' : 'QC' }, 'INSPECTION_REQUEST', async (trx) => {
        const row = await trx.insertInto('inspection_request').values({
            task_id: String(taskId),
            inspection_point_id: String(pointId),
            version_id: String(versionId),
            request_type: requestType,
            created_by: String(actor.accountId),
        }).returning('id').executeTakeFirstOrThrow();
        return Number(row.id);
    });
}
async function recordPassInspection(qc, taskId, pointId, crewId, requestId) {
    const criteria = await db.selectFrom('inspection_criterion').select('id').where('point_id', '=', String(pointId)).orderBy('sort_order').execute();
    await withAction({ accountId: qc.accountId, actingRole: 'QC' }, 'INSPECTION_RECORD', async (trx) => {
        const inspection = await trx.insertInto('inspection').values({
            request_id: String(requestId),
            task_id: String(taskId),
            inspection_point_id: String(pointId),
            crew_id: String(crewId),
            inspector_id: String(qc.accountId),
            recorded_at: new Date(),
            conclusion: 'PASS',
        }).returning('id').executeTakeFirstOrThrow();
        if (criteria.length) {
            await trx.insertInto('criterion_result').values(criteria.map((criterion) => ({
                inspection_id: inspection.id,
                criterion_id: criterion.id,
                result: 'PASS',
            }))).execute();
        }
    });
}
function dateKey(value) {
    return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value));
}
