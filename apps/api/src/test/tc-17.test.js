import { describe, expect, it } from 'vitest';
import { db } from '../db/kysely';
import { withAction } from '../db/withAction';
import { cmd, expectError, login, q, useTestDatabase } from './helpers';
useTestDatabase();
describe('TC-17: Khai báo việc tiền nhiệm (FR-17)', () => {
    it('lọc lựa chọn, chặn vòng, cho sửa trước khi bắt đầu và lưu trạng thái, nhật ký', async () => {
        const manager = await login('0900000002');
        const coordinator = await login('0900000003');
        const coordinatorK3 = await login('0900000004');
        const projectId = 1;
        const suffix = String(Date.now());
        const structure = await q(manager, 'PROJECT_STRUCTURE', { projectId });
        expect(structure.response.status).toBe(200);
        const areaK1 = structure.body.sections.flatMap((section) => section.areas).find((area) => area.code === 'K1');
        const areaK3 = structure.body.sections.flatMap((section) => section.areas).find((area) => area.code === 'K3');
        expect(areaK1).toBeDefined();
        expect(areaK3).toBeDefined();
        const workTypes = await q(manager, 'WORK_TYPES', { projectId, onlyUsable: true });
        const workType = workTypes.body.find((item) => item.code === 'LCV-02');
        expect(workType?.effectiveVersionId).toBeTruthy();
        async function createTask(actor, areaId, name, predecessorIds = []) {
            const result = await cmd(actor, 'TASK_CREATE', {
                projectId,
                areaId,
                workTypeId: workType.id,
                name: `${name} ${suffix}`,
                description: 'Công việc phục vụ kiểm chứng TC-17',
                plannedStartDate: '2026-10-30',
                dueDate: '2026-11-05',
                predecessorIds,
            });
            expect(result.response.status).toBe(200);
            return result.body.id;
        }
        const taskA = await createTask(coordinator, Number(areaK1.id), 'Công việc A TC-17');
        const taskB = await createTask(coordinator, Number(areaK1.id), 'Công việc B TC-17');
        const taskC = await createTask(coordinator, Number(areaK1.id), 'Công việc C TC-17');
        const taskInOtherArea = await createTask(coordinatorK3, Number(areaK3.id), 'Công việc khu vực K3 TC-17');
        const cycleTaskCodes = await db.selectFrom('task').select(['id', 'code']).where('id', 'in', [taskA, taskB, taskC].map(String)).execute();
        const codeById = new Map(cycleTaskCodes.map((task) => [Number(task.id), task.code]));
        await expectError(cmd(coordinator, 'TASK_SET_PREDECESSORS', { taskId: taskA, predecessorIds: [taskA] }), 'RULE', 'FR-17');
        const optionsBeforeCancel = await q(coordinator, 'TASK_PREDECESSOR_OPTIONS', { taskId: taskA });
        expect(optionsBeforeCancel.response.status).toBe(200);
        expect(optionsBeforeCancel.body.map((item) => item.id)).not.toContain(taskA);
        expect(optionsBeforeCancel.body.map((item) => item.id)).toContain(taskInOtherArea);
        const cycleFirst = await cmd(coordinator, 'TASK_SET_PREDECESSORS', { taskId: taskA, predecessorIds: [taskB] });
        const cycleSecond = await cmd(coordinator, 'TASK_SET_PREDECESSORS', { taskId: taskB, predecessorIds: [taskC] });
        expect(cycleFirst.response.status).toBe(200);
        expect(cycleSecond.response.status).toBe(200);
        const cycleError = await expectError(cmd(coordinator, 'TASK_SET_PREDECESSORS', { taskId: taskC, predecessorIds: [taskA] }), 'RULE', 'FR-17');
        expect(cycleError.message).toContain('Khai báo tạo vòng chờ nhau:');
        for (const taskId of [taskC, taskA, taskB])
            expect(cycleError.message).toContain(codeById.get(taskId));
        await expectError(cmd(coordinator, 'TASK_CREATE', {
            projectId,
            areaId: Number(areaK1.id),
            workTypeId: workType.id,
            name: `Công việc sai dự án TC-17 ${suffix}`,
            plannedStartDate: '2026-10-30',
            dueDate: '2026-11-05',
            predecessorIds: [999999999],
        }), 'RULE', 'FR-17');
        const duplicateReferenceTask = await createTask(coordinator, Number(areaK1.id), 'Công việc khử trùng TC-17', [taskB, taskB]);
        const duplicateRows = await db.selectFrom('task_predecessor').select('predecessor_id').where('task_id', '=', String(duplicateReferenceTask)).execute();
        expect(duplicateRows).toEqual([{ predecessor_id: String(taskB) }]);
        const assignment = await db
            .selectFrom('project_crew as pc')
            .innerJoin('crew', 'crew.id', 'pc.crew_id')
            .innerJoin('crew_member as leader', 'leader.crew_id', 'crew.id')
            .select(['pc.crew_id as crewId', 'leader.account_id as leaderAccountId'])
            .where('pc.project_id', '=', String(projectId))
            .where('pc.left_on', 'is', null)
            .where('crew.status', '=', 'ACTIVE')
            .where('leader.role', '=', 'LEADER')
            .where('leader.valid_to', 'is', null)
            .executeTakeFirstOrThrow();
        const leaderAccountId = Number(assignment.leaderAccountId);
        async function assignAndAccept(taskId) {
            await withAction({ accountId: coordinator.accountId, actingRole: 'COORDINATOR' }, 'ASSIGN', async (trx) => {
                await trx.insertInto('crew_assignment').values({
                    task_id: String(taskId),
                    crew_id: String(assignment.crewId),
                    assigned_by: String(coordinator.accountId),
                }).execute();
                await trx.updateTable('task').set({ status: 'AWAITING_ACCEPTANCE' }).where('id', '=', String(taskId)).execute();
            });
            await withAction({ accountId: leaderAccountId, actingRole: 'CREW_LEADER' }, 'ACCEPT', async (trx) => {
                await trx.updateTable('crew_assignment').set({ accepted_by: String(leaderAccountId), accepted_at: new Date() })
                    .where('task_id', '=', String(taskId)).where('revoked_at', 'is', null).execute();
                await trx.updateTable('task').set({ status: 'ACCEPTED' }).where('id', '=', String(taskId)).execute();
            });
        }
        const awaitingTask = await createTask(coordinator, Number(areaK1.id), 'Công việc chờ tiếp nhận TC-17');
        await withAction({ accountId: coordinator.accountId, actingRole: 'COORDINATOR' }, 'ASSIGN', async (trx) => {
            await trx.insertInto('crew_assignment').values({
                task_id: String(awaitingTask),
                crew_id: String(assignment.crewId),
                assigned_by: String(coordinator.accountId),
            }).execute();
            await trx.updateTable('task').set({ status: 'AWAITING_ACCEPTANCE' }).where('id', '=', String(awaitingTask)).execute();
        });
        expect((await cmd(coordinator, 'TASK_SET_PREDECESSORS', { taskId: awaitingTask, predecessorIds: [taskB] })).response.status).toBe(200);
        expect((await cmd(coordinator, 'TASK_SET_PREDECESSORS', { taskId: awaitingTask, predecessorIds: [] })).response.status).toBe(200);
        const acceptedTask = await createTask(coordinator, Number(areaK1.id), 'Công việc đã tiếp nhận TC-17');
        await assignAndAccept(acceptedTask);
        expect((await cmd(coordinator, 'TASK_SET_PREDECESSORS', { taskId: acceptedTask, predecessorIds: [taskB] })).response.status).toBe(200);
        expect((await cmd(coordinator, 'TASK_SET_PREDECESSORS', { taskId: acceptedTask, predecessorIds: [] })).response.status).toBe(200);
        const cancelledTask = await createTask(coordinator, Number(areaK1.id), 'Công việc tiền nhiệm bị hủy TC-17');
        const dependentTask = await createTask(coordinator, Number(areaK1.id), 'Công việc cần khai báo lại TC-17', [cancelledTask]);
        await withAction({ accountId: manager.accountId, actingRole: 'PROJECT_MANAGER' }, 'CANCEL', async (trx) => {
            await trx.updateTable('task').set({ status: 'CANCELLED' }).where('id', '=', String(cancelledTask)).execute();
        }, { reason: 'Hủy để kiểm chứng TC-17' });
        const optionsAfterCancel = await q(coordinator, 'TASK_PREDECESSOR_OPTIONS', { taskId: dependentTask });
        expect(optionsAfterCancel.body.map((item) => item.id)).not.toContain(dependentTask);
        expect(optionsAfterCancel.body.map((item) => item.id)).not.toContain(cancelledTask);
        await expectError(cmd(coordinator, 'TASK_SET_PREDECESSORS', { taskId: duplicateReferenceTask, predecessorIds: [cancelledTask] }), 'RULE', 'FR-17');
        const canceledDetail = await q(coordinator, 'TASK', { taskId: dependentTask });
        expect(canceledDetail.body.predecessors).toEqual([
            expect.objectContaining({ id: cancelledTask, status: 'CANCELLED' }),
        ]);
        expect(canceledDetail.body.allowedActions.map((action) => action.action)).toContain('SET_PREDECESSORS');
        const replacementTask = await createTask(coordinator, Number(areaK1.id), 'Công việc thay thế TC-17');
        expect((await cmd(coordinator, 'TASK_SET_PREDECESSORS', { taskId: dependentTask, predecessorIds: [replacementTask] })).response.status).toBe(200);
        const predecessorAudit = await db.selectFrom('audit_log').select('action')
            .where('object_type', '=', 'task_predecessor')
            .where('object_id', '=', `${dependentTask}/${cancelledTask}`)
            .execute();
        expect(predecessorAudit.map((row) => row.action)).toEqual(expect.arrayContaining(['ADD_PREDECESSOR', 'REMOVE_PREDECESSOR']));
        const inProgressTask = await createTask(coordinator, Number(areaK1.id), 'Công việc đang thực hiện TC-17');
        await assignAndAccept(inProgressTask);
        const inProgress = await db.selectFrom('task').select('catalog_version_id').where('id', '=', String(inProgressTask)).executeTakeFirstOrThrow();
        const mandatoryItems = await db.selectFrom('checklist_item').select(['id', 'version_id'])
            .where('version_id', '=', inProgress.catalog_version_id).where('is_mandatory', '=', true).execute();
        await withAction({ accountId: leaderAccountId, actingRole: 'CREW_LEADER' }, 'CHECKLIST', async (trx) => {
            await trx.insertInto('checklist_result').values(mandatoryItems.map((item) => ({
                task_id: String(inProgressTask),
                checklist_item_id: item.id,
                version_id: item.version_id,
                result: 'PASS',
                recorded_by: String(leaderAccountId),
                recorded_at: new Date(),
            }))).execute();
        });
        await withAction({ accountId: leaderAccountId, actingRole: 'CREW_LEADER' }, 'START', async (trx) => {
            await trx.updateTable('task').set({ status: 'IN_PROGRESS' }).where('id', '=', String(inProgressTask)).execute();
        });
        await expectError(cmd(coordinator, 'TASK_SET_PREDECESSORS', { taskId: inProgressTask, predecessorIds: [] }), 'RULE', 'FR-17');
        await expectError(cmd(coordinator, 'TASK_SET_PREDECESSORS', { taskId: inProgressTask, predecessorIds: [taskB] }), 'RULE', 'FR-17');
        const inProgressDetail = await q(coordinator, 'TASK', { taskId: inProgressTask });
        expect(inProgressDetail.body.allowedActions.map((action) => action.action)).not.toContain('SET_PREDECESSORS');
    });
});
