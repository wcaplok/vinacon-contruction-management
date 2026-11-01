import { describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { taskCardSchema, taskDetailSchema } from '@vinacon/shared';
import { db } from '../db/kysely';
import { withAction } from '../db/withAction';
import { remindReview } from '../jobs/reminders';
import { cmd, expectError, login, q, useTestDatabase } from './helpers';
useTestDatabase();
describe('TC-20: Gửi yêu cầu xem xét (FR-20)', () => {
    it('giữ phân công và trạng thái, chỉ cho một yêu cầu chờ, rút được, gửi thông báo và chặn khi Thi công xong', async () => {
        const suffix = String(Date.now());
        const projectId = 1;
        const manager = await login('0900000002');
        const coordinator = await login('0900000003');
        const leader = await login('0900000011', 'Vinacon2026', 'MOBILE');
        const otherLeader = await login('0900000013', 'Vinacon2026', 'MOBILE');
        const area = await db.selectFrom('area')
            .select(['id', 'code'])
            .where('project_id', '=', String(projectId))
            .where('code', '=', 'K1')
            .executeTakeFirstOrThrow();
        const members = await q(manager, 'PROJECT_MEMBERS', { projectId });
        const coordinatorMember = members.body.find((member) => member.accountId === coordinator.accountId && member.role === 'COORDINATOR');
        expect(coordinatorMember).toBeDefined();
        await cmd(manager, 'MEMBER_SET_AREAS', { memberId: coordinatorMember.memberId, areaIds: [Number(area.id)] });
        const workTypes = await q(manager, 'WORK_TYPES', { projectId, onlyUsable: true });
        const workType = workTypes.body.find((item) => item.code === 'LCV-02');
        expect(workType?.effectiveVersionId).toBeTruthy();
        const crew = await db.selectFrom('project_crew as projectCrew')
            .innerJoin('crew', 'crew.id', 'projectCrew.crew_id')
            .innerJoin('crew_member as crewMember', (join) => join
            .onRef('crewMember.crew_id', '=', 'crew.id')
            .on('crewMember.role', '=', 'LEADER')
            .on('crewMember.valid_to', 'is', null))
            .innerJoin('account', (join) => join
            .onRef('account.id', '=', 'crewMember.account_id')
            .on('account.status', '=', 'ACTIVE'))
            .select(['crew.id as crewId', 'account.phone as phone'])
            .where('projectCrew.project_id', '=', String(projectId))
            .where('projectCrew.left_on', 'is', null)
            .where('crew.status', '=', 'ACTIVE')
            .where('crew.trade_id', '=', Number(workType.tradeId))
            .where('account.id', '=', String(leader.accountId))
            .executeTakeFirstOrThrow();
        const createdTask = await cmd(coordinator, 'TASK_CREATE', {
            projectId,
            areaId: Number(area.id),
            workTypeId: workType.id,
            name: `Yêu cầu xem xét TC-20 ${suffix}`,
            plannedStartDate: '2026-11-02',
            dueDate: '2026-11-06',
            plannedQuantity: 3.4,
            unit: 'tấn',
            predecessorIds: [],
        });
        expect(createdTask.response.status).toBe(200);
        const taskId = createdTask.body.id;
        expect((await cmd(coordinator, 'TASK_ASSIGN', { taskIds: [taskId], crewId: Number(crew.crewId) })).response.status).toBe(200);
        const before = await db.selectFrom('crew_assignment')
            .select(['id', 'crew_id as crewId', 'revoked_at as revokedAt'])
            .where('task_id', '=', String(taskId))
            .where('revoked_at', 'is', null)
            .executeTakeFirstOrThrow();
        const initialStatus = await db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow();
        const requestResult = await cmd(leader, 'REVIEW_REQUEST_CREATE', {
            taskId,
            reasonCode: 'OVERLOADED',
            proposal: 'RESCHEDULE',
            note: 'Tổ đang dồn nhân lực sàn tầng 2',
        });
        expect(requestResult.response.status).toBe(200);
        const reviewRequestId = requestResult.body.id;
        const [review, task, assignment] = await Promise.all([
            db.selectFrom('review_request')
                .select(['id', 'assignment_id as assignmentId', 'reason_code as reasonCode', 'proposal', 'note', 'status'])
                .where('id', '=', String(reviewRequestId))
                .executeTakeFirstOrThrow(),
            db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow(),
            db.selectFrom('crew_assignment')
                .select(['id', 'crew_id as crewId', 'revoked_at as revokedAt'])
                .where('task_id', '=', String(taskId))
                .where('revoked_at', 'is', null)
                .executeTakeFirstOrThrow(),
        ]);
        expect(review).toMatchObject({
            id: String(reviewRequestId),
            assignmentId: String(before.id),
            reasonCode: 'OVERLOADED',
            proposal: 'RESCHEDULE',
            note: 'Tổ đang dồn nhân lực sàn tầng 2',
            status: 'PENDING',
        });
        expect(task.status).toBe(initialStatus.status);
        expect(assignment).toMatchObject({ id: before.id, crewId: before.crewId, revokedAt: null });
        const taskQuery = await q(leader, 'TASK', { taskId });
        expect(taskQuery.response.status).toBe(200);
        const taskDetail = taskDetailSchema.parse(taskQuery.body);
        expect(taskDetail.pendingReview).toMatchObject({
            id: reviewRequestId,
            reasonCode: 'OVERLOADED',
            proposal: 'RESCHEDULE',
            note: 'Tổ đang dồn nhân lực sàn tầng 2',
        });
        expect(taskDetail.allowedActions.map((action) => action.action)).toContain('REVIEW_WITHDRAW');
        expect(taskDetail.allowedActions.map((action) => action.action)).not.toContain('REVIEW_REQUEST');
        const crewTasks = await q(leader, 'MY_CREW_TASKS', { projectId, status: 'AWAITING_ACCEPTANCE' });
        const cards = taskCardSchema.array().parse(crewTasks.body);
        const card = cards.find((item) => item.id === taskId);
        expect(card?.actions?.map((action) => action.action)).toContain('REVIEW_WITHDRAW');
        expect(card?.actions?.map((action) => action.action)).not.toContain('REVIEW_REQUEST');
        const requestedNotifications = await db.selectFrom('notification')
            .select(['recipient_id as recipientId', 'event_code as eventCode', 'object_type as objectType', 'object_id as objectId', 'content', 'needs_push as needsPush'])
            .where('event_code', '=', 'REVIEW_REQUESTED')
            .where('object_id', '=', String(reviewRequestId))
            .execute();
        expect(requestedNotifications).toHaveLength(1);
        expect(requestedNotifications[0]).toMatchObject({
            recipientId: String(coordinator.accountId),
            eventCode: 'REVIEW_REQUESTED',
            objectType: 'review_request',
            objectId: String(reviewRequestId),
            needsPush: true,
        });
        expect(requestedNotifications[0]?.content).toContain('Tổ cốt thép 1 gửi yêu cầu xem xét');
        expect(requestedNotifications[0]?.content).toContain('Quá tải');
        const threshold = await db.selectFrom('project_threshold')
            .select('review_wait_hours as hours')
            .where('project_id', '=', String(projectId))
            .executeTakeFirstOrThrow();
        const overdueAt = new Date(Date.now() + Number(threshold.hours) * 60 * 60 * 1000 + 1000);
        expect(await remindReview(overdueAt)).toBe(1);
        expect(await remindReview(overdueAt)).toBe(0);
        const overdueNotifications = await db.selectFrom('notification')
            .select(['recipient_id as recipientId', 'needs_push as needsPush', 'content'])
            .where('event_code', '=', 'REVIEW_OVERDUE')
            .where('object_type', '=', 'review_request')
            .where('object_id', '=', String(reviewRequestId))
            .execute();
        expect(overdueNotifications.map((item) => Number(item.recipientId)).sort()).toEqual([manager.accountId, coordinator.accountId].sort());
        expect(overdueNotifications.every((item) => item.needsPush)).toBe(true);
        expect(overdueNotifications[0]?.content).toContain('chờ xét quá');
        const duplicate = await cmd(leader, 'REVIEW_REQUEST_CREATE', { taskId, reasonCode: 'OTHER' });
        expect(duplicate.response.status).toBe(409);
        expect(duplicate.body.error.message).toBe('Công việc đã có yêu cầu xem xét đang chờ xét');
        await expectError(cmd(otherLeader, 'REVIEW_REQUEST_WITHDRAW', { reviewRequestId }), 'FORBIDDEN');
        const withdrawn = await cmd(leader, 'REVIEW_REQUEST_WITHDRAW', { reviewRequestId });
        expect(withdrawn.response.status).toBe(200);
        const withdrawnRequest = await db.selectFrom('review_request')
            .select(['status', 'withdrawn_at as withdrawnAt', 'withdraw_reason as withdrawReason'])
            .where('id', '=', String(reviewRequestId))
            .executeTakeFirstOrThrow();
        expect(withdrawnRequest.status).toBe('WITHDRAWN');
        expect(withdrawnRequest.withdrawnAt).not.toBeNull();
        expect(withdrawnRequest.withdrawReason).toBe('Tổ trưởng rút');
        await expectError(cmd(leader, 'REVIEW_REQUEST_WITHDRAW', { reviewRequestId }), 'RULE', 'FR-20');
        const taskAfterWithdrawal = taskDetailSchema.parse((await q(leader, 'TASK', { taskId })).body);
        expect(taskAfterWithdrawal.allowedActions.map((action) => action.action)).toContain('REVIEW_REQUEST');
        expect(taskAfterWithdrawal.allowedActions.map((action) => action.action)).not.toContain('REVIEW_WITHDRAW');
        const repeated = await cmd(leader, 'REVIEW_REQUEST_CREATE', { taskId, reasonCode: 'SHORT_STAFFED' });
        expect(repeated.response.status).toBe(200);
        expect(repeated.body.id).not.toBe(reviewRequestId);
        expect((await cmd(leader, 'REVIEW_REQUEST_WITHDRAW', { reviewRequestId: repeated.body.id })).response.status).toBe(200);
        expect((await cmd(leader, 'TASK_ACCEPT', { taskId })).response.status).toBe(200);
        const acceptedReview = await cmd(leader, 'REVIEW_REQUEST_CREATE', {
            taskId,
            reasonCode: 'BUSY_ELSEWHERE',
            proposal: 'CHANGE_CREW',
        });
        expect(acceptedReview.response.status).toBe(200);
        const statusWhileAccepted = await db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow();
        expect(statusWhileAccepted.status).toBe('ACCEPTED');
        expect((await cmd(leader, 'REVIEW_REQUEST_WITHDRAW', { reviewRequestId: acceptedReview.body.id })).response.status).toBe(200);
        const checklistItems = await db.selectFrom('task')
            .innerJoin('checklist_item as item', 'item.version_id', 'task.catalog_version_id')
            .select('item.id as itemId')
            .where('task.id', '=', String(taskId))
            .execute();
        await withAction({ accountId: leader.accountId, actingRole: 'CREW_LEADER' }, 'CHECKLIST', async (trx) => {
            for (const item of checklistItems) {
                await trx.insertInto('checklist_result').values({
                    task_id: String(taskId),
                    checklist_item_id: String(item.itemId),
                    version_id: String(workType.effectiveVersionId),
                    result: 'PASS',
                    recorded_by: String(leader.accountId),
                    recorded_at: sql `now()`,
                }).onConflict((conflict) => conflict.columns(['task_id', 'checklist_item_id']).doUpdateSet({
                    result: 'PASS',
                    recorded_by: String(leader.accountId),
                    recorded_at: sql `now()`,
                })).execute();
            }
        });
        await withAction({ accountId: leader.accountId, actingRole: 'CREW_LEADER' }, 'START', async (trx) => {
            await trx.updateTable('task').set({ status: 'IN_PROGRESS' }).where('id', '=', String(taskId)).execute();
        });
        await withAction({ accountId: leader.accountId, actingRole: 'CREW_LEADER' }, 'REPORT_DONE', async (trx) => {
            await trx.updateTable('task').set({ status: 'CONSTRUCTION_DONE' }).where('id', '=', String(taskId)).execute();
        });
        await expectError(cmd(leader, 'REVIEW_REQUEST_CREATE', { taskId, reasonCode: 'OVERLOADED' }), 'RULE', 'FR-20');
    });
});
