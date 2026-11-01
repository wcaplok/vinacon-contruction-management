import { CONCLUSION_LABEL, EVENTS, EXCEPTION_STATUS_LABEL, INSPECTION_REQUEST_TYPE_LABEL, ISSUE_LEVEL_LABEL, REVIEW_DECISION_LABEL, REVIEW_REASON_LABEL } from '@vinacon/shared';
import { sql } from 'kysely';
export async function markNotificationRead(trx, notificationId, recipientId) {
    const updated = await trx.updateTable('notification')
        .set({ read_at: sql `coalesce(read_at, now())` })
        .where('id', '=', String(notificationId))
        .where('recipient_id', '=', String(recipientId))
        .returning('id')
        .executeTakeFirst();
    return Boolean(updated);
}
export async function notify(trx, event, ref) {
    const definition = EVENTS[event];
    if (event === 'SYNC_NOT_APPLIED') {
        if (ref.taskId === undefined)
            return;
        const task = await trx.selectFrom('task')
            .select(['id', 'project_id as projectId', 'area_id as areaId', 'code as taskCode'])
            .where('id', '=', String(ref.taskId))
            .executeTakeFirst();
        if (!task)
            return;
        const coordinators = await trx.selectFrom('area_assignment as assignment')
            .innerJoin('project_member as member', 'member.id', 'assignment.member_id')
            .innerJoin('account as account', 'account.id', 'member.account_id')
            .select('member.account_id as accountId')
            .where('assignment.project_id', '=', task.projectId)
            .where('assignment.area_id', '=', task.areaId)
            .where('assignment.valid_to', 'is', null)
            .where('member.role', '=', 'COORDINATOR')
            .where('member.valid_to', 'is', null)
            .where('account.status', '=', 'ACTIVE')
            .execute();
        const recipients = new Set(coordinators.map((row) => Number(row.accountId)));
        if (ref.actorAccountId !== undefined)
            recipients.add(ref.actorAccountId);
        const content = fill(definition.template, {
            kindLabel: ref.kindLabel ?? 'Dữ liệu ngoại tuyến',
            deviceTime: formatVietnameseDateTime(ref.deviceTime ?? new Date()),
            taskCode: task.taskCode,
            reason: ref.reason ?? '',
        });
        for (const recipientId of recipients) {
            await trx.insertInto('notification').values({
                recipient_id: recipientId,
                project_id: Number(task.projectId),
                event_code: event,
                object_type: definition.object,
                object_id: Number(task.id),
                content,
                needs_push: definition.push.length > 0,
            }).execute();
        }
        return;
    }
    if (event === 'INSPECTION_REQUESTED') {
        if (ref.inspectionRequestId === undefined)
            return;
        const request = await trx.selectFrom('inspection_request as request')
            .innerJoin('task as task', 'task.id', 'request.task_id')
            .innerJoin('inspection_point as point', 'point.id', 'request.inspection_point_id')
            .select([
            'request.id as id',
            'request.request_type as requestType',
            'task.project_id as projectId',
            'task.area_id as areaId',
            'task.code as taskCode',
            'task.name as taskName',
            'point.name as pointName',
        ])
            .where('request.id', '=', String(ref.inspectionRequestId))
            .executeTakeFirst();
        if (!request)
            return;
        const qcRows = await trx.selectFrom('project_member as member')
            .innerJoin('account as account', 'account.id', 'member.account_id')
            .select('member.account_id as accountId')
            .where('member.project_id', '=', request.projectId)
            .where('member.role', '=', 'QC')
            .where('member.valid_to', 'is', null)
            .where('account.status', '=', 'ACTIVE')
            .execute();
        const qcRecipients = new Set(qcRows.map((item) => Number(item.accountId)));
        const areaCoordinators = await trx.selectFrom('area_assignment as assignment')
            .innerJoin('project_member as member', 'member.id', 'assignment.member_id')
            .innerJoin('account as account', 'account.id', 'member.account_id')
            .select('member.account_id as accountId')
            .where('assignment.project_id', '=', request.projectId)
            .where('assignment.area_id', '=', request.areaId)
            .where('assignment.valid_to', 'is', null)
            .where('member.role', '=', 'COORDINATOR')
            .where('member.valid_to', 'is', null)
            .where('account.status', '=', 'ACTIVE')
            .execute();
        const areaRecipients = new Set(areaCoordinators.map((item) => Number(item.accountId)));
        if (areaRecipients.size === 0) {
            const managers = await trx.selectFrom('project_member as member')
                .innerJoin('account as account', 'account.id', 'member.account_id')
                .select('member.account_id as accountId')
                .where('member.project_id', '=', request.projectId)
                .where('member.role', '=', 'PROJECT_MANAGER')
                .where('member.valid_to', 'is', null)
                .where('account.status', '=', 'ACTIVE')
                .execute();
            for (const manager of managers)
                areaRecipients.add(Number(manager.accountId));
        }
        const recipients = new Set([...qcRecipients, ...areaRecipients]);
        const content = fill(definition.template, {
            taskCode: request.taskCode,
            taskName: request.taskName,
            pointName: request.pointName,
            requestTypeLabel: INSPECTION_REQUEST_TYPE_LABEL[request.requestType],
        });
        for (const recipientId of recipients) {
            await trx.insertInto('notification').values({
                recipient_id: recipientId,
                project_id: Number(request.projectId),
                event_code: event,
                object_type: definition.object,
                object_id: Number(request.id),
                content,
                needs_push: definition.push.length > 0 && qcRecipients.has(recipientId),
                ...(ref.occurredAt ? { created_at: ref.occurredAt } : {}),
            }).execute();
        }
        return;
    }
    if (event === 'REVISION_REQUESTED' || event === 'TASK_COMPLETED') {
        if (ref.taskId === undefined)
            return;
        const task = await trx.selectFrom('task')
            .select(['id', 'project_id as projectId', 'code as taskCode', 'name as taskName'])
            .where('id', '=', String(ref.taskId))
            .executeTakeFirst();
        if (!task)
            return;
        const recipients = await loadTaskCrewLeaders(trx, Number(task.id));
        if (recipients.length === 0)
            return;
        const content = fill(definition.template, {
            taskCode: task.taskCode,
            taskName: task.taskName,
            reason: ref.reason ?? '',
        });
        for (const recipientId of recipients) {
            await trx.insertInto('notification').values({
                recipient_id: recipientId,
                project_id: Number(task.projectId),
                event_code: event,
                object_type: definition.object,
                object_id: Number(task.id),
                content,
                needs_push: definition.push.length > 0,
            }).execute();
        }
        return;
    }
    if (event === 'PREDECESSORS_READY') {
        if (ref.taskId === undefined)
            return;
        const dependents = await trx.selectFrom('task_predecessor as predecessor')
            .innerJoin('task as dependent', 'dependent.id', 'predecessor.task_id')
            .select([
            'dependent.id as id',
            'dependent.project_id as projectId',
            'dependent.code as taskCode',
            'dependent.name as taskName',
        ])
            .where('predecessor.predecessor_id', '=', String(ref.taskId))
            .where('dependent.status', '=', 'ACCEPTED')
            .execute();
        for (const dependent of dependents) {
            const unfinishedPredecessor = await trx.selectFrom('task_predecessor as predecessor')
                .innerJoin('task as previousTask', 'previousTask.id', 'predecessor.predecessor_id')
                .select('previousTask.id')
                .where('predecessor.task_id', '=', String(dependent.id))
                .where('previousTask.status', '!=', 'COMPLETED')
                .executeTakeFirst();
            if (unfinishedPredecessor)
                continue;
            const recipients = await loadTaskCrewLeaders(trx, Number(dependent.id));
            const content = fill(definition.template, {
                taskCode: dependent.taskCode,
                taskName: dependent.taskName,
            });
            for (const recipientId of recipients) {
                await trx.insertInto('notification').values({
                    recipient_id: recipientId,
                    project_id: Number(dependent.projectId),
                    event_code: event,
                    object_type: definition.object,
                    object_id: Number(dependent.id),
                    content,
                    needs_push: definition.push.length > 0,
                }).execute();
            }
        }
        return;
    }
    if (event === 'INSPECTION_WAIT_OVERDUE') {
        if (ref.inspectionRequestId === undefined)
            return;
        const request = await trx.selectFrom('inspection_request as request')
            .innerJoin('task as task', 'task.id', 'request.task_id')
            .innerJoin('inspection_point as point', 'point.id', 'request.inspection_point_id')
            .select([
            'request.id as id',
            'request.status as status',
            'task.project_id as projectId',
            'task.area_id as areaId',
            'task.code as taskCode',
            'point.name as pointName',
        ])
            .where('request.id', '=', String(ref.inspectionRequestId))
            .executeTakeFirst();
        if (!request || request.status !== 'WAITING')
            return;
        const qcRows = await trx.selectFrom('project_member as member')
            .innerJoin('account as account', 'account.id', 'member.account_id')
            .select('member.account_id as accountId')
            .where('member.project_id', '=', request.projectId)
            .where('member.role', '=', 'QC')
            .where('member.valid_to', 'is', null)
            .where('account.status', '=', 'ACTIVE')
            .execute();
        const qcRecipients = new Set(qcRows.map((row) => Number(row.accountId)));
        const coordinatorRows = await trx.selectFrom('area_assignment as assignment')
            .innerJoin('project_member as member', 'member.id', 'assignment.member_id')
            .innerJoin('account as account', 'account.id', 'member.account_id')
            .select('member.account_id as accountId')
            .where('assignment.project_id', '=', request.projectId)
            .where('assignment.area_id', '=', request.areaId)
            .where('assignment.valid_to', 'is', null)
            .where('member.role', '=', 'COORDINATOR')
            .where('member.valid_to', 'is', null)
            .where('account.status', '=', 'ACTIVE')
            .execute();
        const areaRecipients = new Set(coordinatorRows.map((row) => Number(row.accountId)));
        if (areaRecipients.size === 0) {
            const managers = await trx.selectFrom('project_member as member')
                .innerJoin('account as account', 'account.id', 'member.account_id')
                .select('member.account_id as accountId')
                .where('member.project_id', '=', request.projectId)
                .where('member.role', '=', 'PROJECT_MANAGER')
                .where('member.valid_to', 'is', null)
                .where('account.status', '=', 'ACTIVE')
                .execute();
            for (const manager of managers)
                areaRecipients.add(Number(manager.accountId));
        }
        const recipients = new Set([...qcRecipients, ...areaRecipients]);
        for (const recipientId of recipients) {
            await trx.insertInto('notification').values({
                recipient_id: recipientId,
                project_id: Number(request.projectId),
                event_code: event,
                object_type: definition.object,
                object_id: Number(request.id),
                content: fill(definition.template, {
                    taskCode: request.taskCode,
                    pointName: request.pointName,
                    hours: ref.hours ?? 0,
                }),
                needs_push: definition.push.length > 0 && qcRecipients.has(recipientId),
                ...(ref.occurredAt ? { created_at: ref.occurredAt } : {}),
            }).execute();
        }
        return;
    }
    if (event === 'CONSTRUCTION_DONE_WITHDRAWN') {
        if (ref.taskId === undefined)
            return;
        const task = await trx.selectFrom('task')
            .select(['id', 'project_id as projectId', 'area_id as areaId', 'code as taskCode', 'name as taskName'])
            .where('id', '=', String(ref.taskId))
            .executeTakeFirst();
        if (!task)
            return;
        const qcRows = await trx.selectFrom('project_member as member')
            .innerJoin('account as account', 'account.id', 'member.account_id')
            .select('member.account_id as accountId')
            .where('member.project_id', '=', task.projectId)
            .where('member.role', '=', 'QC')
            .where('member.valid_to', 'is', null)
            .where('account.status', '=', 'ACTIVE')
            .execute();
        const qcRecipients = new Set(qcRows.map((row) => Number(row.accountId)));
        const coordinatorRows = await trx.selectFrom('area_assignment as assignment')
            .innerJoin('project_member as member', 'member.id', 'assignment.member_id')
            .innerJoin('account as account', 'account.id', 'member.account_id')
            .select('member.account_id as accountId')
            .where('assignment.project_id', '=', task.projectId)
            .where('assignment.area_id', '=', task.areaId)
            .where('assignment.valid_to', 'is', null)
            .where('member.role', '=', 'COORDINATOR')
            .where('member.valid_to', 'is', null)
            .where('account.status', '=', 'ACTIVE')
            .execute();
        const areaRecipients = new Set(coordinatorRows.map((row) => Number(row.accountId)));
        if (areaRecipients.size === 0) {
            const managers = await trx.selectFrom('project_member as member')
                .innerJoin('account as account', 'account.id', 'member.account_id')
                .select('member.account_id as accountId')
                .where('member.project_id', '=', task.projectId)
                .where('member.role', '=', 'PROJECT_MANAGER')
                .where('member.valid_to', 'is', null)
                .where('account.status', '=', 'ACTIVE')
                .execute();
            for (const manager of managers)
                areaRecipients.add(Number(manager.accountId));
        }
        const recipients = new Set([...qcRecipients, ...areaRecipients]);
        for (const recipientId of recipients) {
            await trx.insertInto('notification').values({
                recipient_id: recipientId,
                project_id: Number(task.projectId),
                event_code: event,
                object_type: definition.object,
                object_id: Number(task.id),
                content: fill(definition.template, { taskCode: task.taskCode }),
                needs_push: definition.push.length > 0 && qcRecipients.has(recipientId),
            }).execute();
        }
        return;
    }
    if (event === 'TASK_STARTED') {
        if (ref.taskId === undefined)
            return;
        const task = await trx.selectFrom('task as task')
            .innerJoin('crew_assignment as assignment', 'assignment.task_id', 'task.id')
            .innerJoin('crew as crew', 'crew.id', 'assignment.crew_id')
            .select([
            'task.id as id',
            'task.project_id as projectId',
            'task.area_id as areaId',
            'task.code as taskCode',
            'task.name as taskName',
            'assignment.assigned_by as assignerId',
            'crew.name as crewName',
        ])
            .where('task.id', '=', String(ref.taskId))
            .where('assignment.revoked_at', 'is', null)
            .executeTakeFirst();
        if (!task)
            return;
        const areaCoordinators = await trx.selectFrom('area_assignment as assignment')
            .innerJoin('project_member as member', 'member.id', 'assignment.member_id')
            .innerJoin('account as account', 'account.id', 'member.account_id')
            .select('member.account_id as accountId')
            .where('assignment.project_id', '=', task.projectId)
            .where('assignment.area_id', '=', task.areaId)
            .where('assignment.valid_to', 'is', null)
            .where('member.role', '=', 'COORDINATOR')
            .where('member.valid_to', 'is', null)
            .where('account.status', '=', 'ACTIVE')
            .execute();
        const recipients = new Set(areaCoordinators.map((item) => Number(item.accountId)));
        if (task.assignerId !== null)
            recipients.add(Number(task.assignerId));
        const content = fill(definition.template, {
            crewName: task.crewName,
            taskCode: task.taskCode,
            taskName: task.taskName,
        });
        for (const recipientId of recipients) {
            await trx.insertInto('notification').values({
                recipient_id: recipientId,
                project_id: Number(task.projectId),
                event_code: event,
                object_type: definition.object,
                object_id: Number(task.id),
                content,
                needs_push: definition.push.length > 0,
            }).execute();
        }
        return;
    }
    if (event === 'TASK_DUE_SOON' || event === 'TASK_OVERDUE') {
        if (ref.taskId === undefined)
            return;
        const task = await trx.selectFrom('task as task')
            .leftJoin('crew_assignment as assignment', (join) => join
            .onRef('assignment.task_id', '=', 'task.id')
            .on('assignment.revoked_at', 'is', null))
            .select([
            'task.id as id',
            'task.project_id as projectId',
            'task.area_id as areaId',
            'task.code as taskCode',
            'task.name as taskName',
            'task.effective_due_date as effectiveDueDate',
            'task.due_date as dueDate',
            'assignment.crew_id as crewId',
        ])
            .where('task.id', '=', String(ref.taskId))
            .executeTakeFirst();
        if (!task)
            return;
        const coordinatorRows = await trx.selectFrom('area_assignment as assignment')
            .innerJoin('project_member as member', 'member.id', 'assignment.member_id')
            .innerJoin('account as account', 'account.id', 'member.account_id')
            .select('account.id as accountId')
            .where('assignment.project_id', '=', task.projectId)
            .where('assignment.area_id', '=', task.areaId)
            .where('assignment.valid_to', 'is', null)
            .where('member.role', '=', 'COORDINATOR')
            .where('member.valid_to', 'is', null)
            .where('account.status', '=', 'ACTIVE')
            .execute();
        const areaRecipients = new Set(coordinatorRows.map((row) => Number(row.accountId)));
        if (areaRecipients.size === 0) {
            const managerRows = await trx.selectFrom('project_member as member')
                .innerJoin('account as account', 'account.id', 'member.account_id')
                .select('account.id as accountId')
                .where('member.project_id', '=', task.projectId)
                .where('member.role', '=', 'PROJECT_MANAGER')
                .where('member.valid_to', 'is', null)
                .where('account.status', '=', 'ACTIVE')
                .execute();
            for (const manager of managerRows)
                areaRecipients.add(Number(manager.accountId));
        }
        const recipients = new Set(areaRecipients);
        if (task.crewId !== null) {
            const leaderRows = await trx.selectFrom('project_crew as projectCrew')
                .innerJoin('crew as crew', 'crew.id', 'projectCrew.crew_id')
                .innerJoin('crew_member as member', (join) => join
                .onRef('member.crew_id', '=', 'crew.id')
                .on('member.role', '=', 'LEADER')
                .on('member.valid_to', 'is', null))
                .innerJoin('account as account', (join) => join
                .onRef('account.id', '=', 'member.account_id')
                .on('account.status', '=', 'ACTIVE'))
                .select('account.id as accountId')
                .where('projectCrew.project_id', '=', task.projectId)
                .where('projectCrew.crew_id', '=', task.crewId)
                .where('projectCrew.left_on', 'is', null)
                .where('crew.status', '=', 'ACTIVE')
                .execute();
            for (const leader of leaderRows)
                recipients.add(Number(leader.accountId));
        }
        const content = fill(definition.template, {
            taskCode: task.taskCode,
            taskName: task.taskName,
            dueDate: formatVietnameseDate(task.effectiveDueDate ?? task.dueDate),
        });
        for (const recipientId of recipients) {
            await trx.insertInto('notification').values({
                recipient_id: recipientId,
                project_id: Number(task.projectId),
                event_code: event,
                object_type: definition.object,
                object_id: Number(task.id),
                content,
                needs_push: definition.push.length > 0,
                ...(ref.occurredAt ? { created_at: ref.occurredAt } : {}),
            }).execute();
        }
        return;
    }
    if (event === 'REVIEW_REQUESTED' || event === 'REVIEW_OVERDUE') {
        if (ref.reviewRequestId === undefined)
            return;
        const request = await trx.selectFrom('review_request as request')
            .innerJoin('task as task', 'task.id', 'request.task_id')
            .innerJoin('crew_assignment as assignment', 'assignment.id', 'request.assignment_id')
            .innerJoin('crew as crew', 'crew.id', 'assignment.crew_id')
            .select([
            'request.id as id',
            'request.status as status',
            'request.reason_code as reasonCode',
            'task.project_id as projectId',
            'task.area_id as areaId',
            'task.code as taskCode',
            'crew.name as crewName',
        ])
            .where('request.id', '=', String(ref.reviewRequestId))
            .executeTakeFirst();
        if (!request || (event === 'REVIEW_OVERDUE' && request.status !== 'PENDING'))
            return;
        const coordinators = await trx.selectFrom('area_assignment as assignment')
            .innerJoin('project_member as member', 'member.id', 'assignment.member_id')
            .innerJoin('account as account', 'account.id', 'member.account_id')
            .select('member.account_id as accountId')
            .where('assignment.project_id', '=', request.projectId)
            .where('assignment.area_id', '=', request.areaId)
            .where('assignment.valid_to', 'is', null)
            .where('member.role', '=', 'COORDINATOR')
            .where('member.valid_to', 'is', null)
            .where('account.status', '=', 'ACTIVE')
            .execute();
        const recipients = new Set(coordinators.map((item) => Number(item.accountId)));
        if (event === 'REVIEW_OVERDUE') {
            const managers = await trx.selectFrom('project_member as member')
                .innerJoin('account as account', 'account.id', 'member.account_id')
                .select('member.account_id as accountId')
                .where('member.project_id', '=', request.projectId)
                .where('member.role', '=', 'PROJECT_MANAGER')
                .where('member.valid_to', 'is', null)
                .where('account.status', '=', 'ACTIVE')
                .execute();
            for (const manager of managers)
                recipients.add(Number(manager.accountId));
        }
        const content = fill(definition.template, {
            taskCode: request.taskCode,
            crewName: request.crewName,
            reasonLabel: REVIEW_REASON_LABEL[request.reasonCode],
            hours: ref.hours ?? 0,
        });
        for (const recipientId of recipients) {
            await trx.insertInto('notification').values({
                recipient_id: recipientId,
                project_id: Number(request.projectId),
                event_code: event,
                object_type: definition.object,
                object_id: Number(request.id),
                content,
                needs_push: definition.push.length > 0,
                ...(ref.occurredAt ? { created_at: ref.occurredAt } : {}),
            }).execute();
        }
        return;
    }
    if (event === 'REVIEW_DECIDED') {
        if (ref.reviewRequestId === undefined)
            return;
        const request = await trx.selectFrom('review_request as request')
            .innerJoin('task as task', 'task.id', 'request.task_id')
            .innerJoin('crew_assignment as assignment', 'assignment.id', 'request.assignment_id')
            .innerJoin('crew as crew', 'crew.id', 'assignment.crew_id')
            .innerJoin('crew_member as leader', (join) => join
            .onRef('leader.crew_id', '=', 'crew.id')
            .on('leader.role', '=', 'LEADER')
            .on('leader.valid_to', 'is', null))
            .innerJoin('account as account', (join) => join
            .onRef('account.id', '=', 'leader.account_id')
            .on('account.status', '=', 'ACTIVE'))
            .select([
            'task.id as taskId',
            'task.project_id as projectId',
            'task.code as taskCode',
            'request.decision as decision',
            'request.response as response',
            'account.id as leaderAccountId',
        ])
            .where('request.id', '=', String(ref.reviewRequestId))
            .where('request.status', '=', 'DECIDED')
            .executeTakeFirst();
        if (!request)
            return;
        await trx.insertInto('notification').values({
            recipient_id: Number(request.leaderAccountId),
            project_id: Number(request.projectId),
            event_code: event,
            object_type: definition.object,
            object_id: Number(request.taskId),
            content: fill(definition.template, {
                taskCode: request.taskCode,
                decisionLabel: REVIEW_DECISION_LABEL[request.decision],
                response: request.response ?? '',
            }),
            needs_push: definition.push.length > 0,
        }).execute();
        return;
    }
    if (event === 'TASK_REVOKED') {
        if (ref.taskId === undefined || ref.oldLeaderAccountId === undefined)
            return;
        const [task, leader] = await Promise.all([
            trx.selectFrom('task').select(['id', 'project_id as projectId', 'code as taskCode', 'name as taskName'])
                .where('id', '=', String(ref.taskId)).executeTakeFirst(),
            trx.selectFrom('account').select('id').where('id', '=', String(ref.oldLeaderAccountId)).where('status', '=', 'ACTIVE').executeTakeFirst(),
        ]);
        if (!task || !leader)
            return;
        await trx.insertInto('notification').values({
            recipient_id: Number(leader.id),
            project_id: Number(task.projectId),
            event_code: event,
            object_type: definition.object,
            object_id: Number(task.id),
            content: fill(definition.template, {
                taskCode: task.taskCode,
                taskName: task.taskName,
                crewName: ref.crewName ?? '',
                reason: ref.reason ?? '',
            }),
            needs_push: definition.push.length > 0,
        }).execute();
        return;
    }
    if (event === 'TASK_PLAN_CHANGED' || event === 'TASK_SUSPENDED' || event === 'TASK_RESUMED') {
        if (ref.taskId === undefined)
            return;
        const task = await trx.selectFrom('task').select([
            'id',
            'project_id as projectId',
            'code as taskCode',
            'name as taskName',
            'due_date as dueDate',
            'effective_due_date as effectiveDueDate',
        ])
            .where('id', '=', String(ref.taskId)).executeTakeFirst();
        if (!task)
            return;
        const leader = await trx.selectFrom('crew_assignment as assignment')
            .innerJoin('crew as crew', 'crew.id', 'assignment.crew_id')
            .innerJoin('project_crew as projectCrew', (join) => join
            .onRef('projectCrew.crew_id', '=', 'crew.id')
            .on('projectCrew.left_on', 'is', null))
            .innerJoin('crew_member as member', (join) => join
            .onRef('member.crew_id', '=', 'crew.id')
            .on('member.role', '=', 'LEADER')
            .on('member.valid_to', 'is', null))
            .innerJoin('account as account', (join) => join
            .onRef('account.id', '=', 'member.account_id')
            .on('account.status', '=', 'ACTIVE'))
            .select('account.id as accountId')
            .where('assignment.task_id', '=', String(task.id))
            .where('assignment.revoked_at', 'is', null)
            .where('projectCrew.project_id', '=', task.projectId)
            .executeTakeFirst();
        const recipients = new Set();
        if (leader)
            recipients.add(Number(leader.accountId));
        const waitingInspection = await trx.selectFrom('inspection_request')
            .select('id').where('task_id', '=', String(task.id)).where('status', '=', 'WAITING').executeTakeFirst();
        const includeProjectQcs = ref.includeProjectQcs ?? (event !== 'TASK_PLAN_CHANGED' && Boolean(waitingInspection));
        if (includeProjectQcs) {
            const qcs = await trx.selectFrom('project_member as member')
                .innerJoin('account as account', 'account.id', 'member.account_id')
                .select('account.id as accountId')
                .where('member.project_id', '=', task.projectId)
                .where('member.role', '=', 'QC')
                .where('member.valid_to', 'is', null)
                .where('account.status', '=', 'ACTIVE')
                .execute();
            for (const qc of qcs)
                recipients.add(Number(qc.accountId));
        }
        const content = fill(definition.template, {
            taskCode: task.taskCode,
            taskName: task.taskName,
            reason: ref.reason ?? '',
            dueDate: formatVietnameseDate(task.effectiveDueDate ?? task.dueDate),
        });
        for (const recipientId of recipients) {
            await trx.insertInto('notification').values({
                recipient_id: recipientId,
                project_id: Number(task.projectId),
                event_code: event,
                object_type: definition.object,
                object_id: Number(task.id),
                content,
                needs_push: definition.push.length > 0,
            }).execute();
        }
        return;
    }
    if (event === 'TASK_REOPENED') {
        if (ref.taskId === undefined)
            return;
        const task = await trx.selectFrom('task')
            .select(['id', 'project_id as projectId', 'area_id as areaId', 'code as taskCode', 'name as taskName'])
            .where('id', '=', String(ref.taskId))
            .executeTakeFirst();
        if (!task)
            return;
        const recipients = new Set();
        const areaCoordinators = await trx.selectFrom('area_assignment as assignment')
            .innerJoin('project_member as member', 'member.id', 'assignment.member_id')
            .innerJoin('account as account', 'account.id', 'member.account_id')
            .select('account.id as accountId')
            .where('assignment.project_id', '=', task.projectId)
            .where('assignment.area_id', '=', task.areaId)
            .where('assignment.valid_to', 'is', null)
            .where('member.role', '=', 'COORDINATOR')
            .where('member.valid_to', 'is', null)
            .where('account.status', '=', 'ACTIVE')
            .execute();
        for (const coordinator of areaCoordinators)
            recipients.add(Number(coordinator.accountId));
        const qcs = await trx.selectFrom('project_member as member')
            .innerJoin('account as account', 'account.id', 'member.account_id')
            .select('account.id as accountId')
            .where('member.project_id', '=', task.projectId)
            .where('member.role', '=', 'QC')
            .where('member.valid_to', 'is', null)
            .where('account.status', '=', 'ACTIVE')
            .execute();
        for (const qc of qcs)
            recipients.add(Number(qc.accountId));
        const dependentAreas = await trx.selectFrom('task_predecessor as predecessor')
            .innerJoin('task as dependent', 'dependent.id', 'predecessor.task_id')
            .select('dependent.area_id as areaId')
            .where('predecessor.predecessor_id', '=', String(task.id))
            .where('dependent.status', 'not in', ['UNASSIGNED', 'AWAITING_ACCEPTANCE', 'ACCEPTED', 'CANCELLED'])
            .execute();
        const dependentAreaIds = [...new Set(dependentAreas.map((row) => String(row.areaId)))];
        if (dependentAreaIds.length > 0) {
            const dependentCoordinators = await trx.selectFrom('area_assignment as assignment')
                .innerJoin('project_member as member', 'member.id', 'assignment.member_id')
                .innerJoin('account as account', 'account.id', 'member.account_id')
                .select('account.id as accountId')
                .where('assignment.project_id', '=', task.projectId)
                .where('assignment.area_id', 'in', dependentAreaIds)
                .where('assignment.valid_to', 'is', null)
                .where('member.role', '=', 'COORDINATOR')
                .where('member.valid_to', 'is', null)
                .where('account.status', '=', 'ACTIVE')
                .execute();
            for (const coordinator of dependentCoordinators)
                recipients.add(Number(coordinator.accountId));
        }
        const crewLeaders = await trx.selectFrom('crew_assignment as assignment')
            .innerJoin('crew', 'crew.id', 'assignment.crew_id')
            .innerJoin('project_crew as projectCrew', (join) => join
            .onRef('projectCrew.crew_id', '=', 'crew.id')
            .on('projectCrew.project_id', '=', task.projectId)
            .on('projectCrew.left_on', 'is', null))
            .innerJoin('crew_member as member', (join) => join
            .onRef('member.crew_id', '=', 'crew.id')
            .on('member.role', '=', 'LEADER')
            .on('member.valid_to', 'is', null))
            .innerJoin('account as account', (join) => join
            .onRef('account.id', '=', 'member.account_id')
            .on('account.status', '=', 'ACTIVE'))
            .select('account.id as accountId')
            .where('assignment.task_id', '=', String(task.id))
            .where('assignment.revoked_at', 'is', null)
            .where('crew.status', '=', 'ACTIVE')
            .execute();
        for (const leader of crewLeaders)
            recipients.add(Number(leader.accountId));
        if (ref.actorAccountId !== undefined)
            recipients.delete(ref.actorAccountId);
        const content = fill(definition.template, {
            taskCode: task.taskCode,
            taskName: task.taskName,
            reason: ref.reason ?? '',
        });
        for (const recipientId of recipients) {
            await trx.insertInto('notification').values({
                recipient_id: recipientId,
                project_id: Number(task.projectId),
                event_code: event,
                object_type: definition.object,
                object_id: Number(task.id),
                content,
                needs_push: definition.push.length > 0,
            }).execute();
        }
        return;
    }
    if (event === 'TASK_CANCELLED') {
        if (ref.taskId === undefined)
            return;
        const task = await trx.selectFrom('task')
            .select(['id', 'project_id as projectId', 'area_id as areaId', 'code as taskCode', 'name as taskName'])
            .where('id', '=', String(ref.taskId))
            .executeTakeFirst();
        if (!task)
            return;
        const recipients = new Set();
        const areaCoordinators = await trx.selectFrom('area_assignment as assignment')
            .innerJoin('project_member as member', 'member.id', 'assignment.member_id')
            .innerJoin('account as account', 'account.id', 'member.account_id')
            .select('account.id as accountId')
            .where('assignment.project_id', '=', task.projectId)
            .where('assignment.area_id', '=', task.areaId)
            .where('assignment.valid_to', 'is', null)
            .where('member.role', '=', 'COORDINATOR')
            .where('member.valid_to', 'is', null)
            .where('account.status', '=', 'ACTIVE')
            .execute();
        for (const coordinator of areaCoordinators)
            recipients.add(Number(coordinator.accountId));
        const crewLeaders = await trx.selectFrom('crew_assignment as assignment')
            .innerJoin('crew', 'crew.id', 'assignment.crew_id')
            .innerJoin('project_crew as projectCrew', (join) => join
            .onRef('projectCrew.crew_id', '=', 'crew.id')
            .on('projectCrew.left_on', 'is', null))
            .innerJoin('crew_member as member', (join) => join
            .onRef('member.crew_id', '=', 'crew.id')
            .on('member.role', '=', 'LEADER')
            .on('member.valid_to', 'is', null))
            .innerJoin('account as account', (join) => join
            .onRef('account.id', '=', 'member.account_id')
            .on('account.status', '=', 'ACTIVE'))
            .select('account.id as accountId')
            .where('assignment.task_id', '=', String(task.id))
            .where('assignment.revoked_at', 'is', null)
            .where('projectCrew.project_id', '=', task.projectId)
            .execute();
        for (const leader of crewLeaders)
            recipients.add(Number(leader.accountId));
        const dependentAreas = await trx.selectFrom('task_predecessor as predecessor')
            .innerJoin('task as dependent', 'dependent.id', 'predecessor.task_id')
            .select('dependent.area_id as areaId')
            .where('predecessor.predecessor_id', '=', String(task.id))
            .execute();
        const dependentAreaIds = [...new Set(dependentAreas.map((row) => String(row.areaId)))];
        if (dependentAreaIds.length > 0) {
            const dependentCoordinators = await trx.selectFrom('area_assignment as assignment')
                .innerJoin('project_member as member', 'member.id', 'assignment.member_id')
                .innerJoin('account as account', 'account.id', 'member.account_id')
                .select('account.id as accountId')
                .where('assignment.project_id', '=', task.projectId)
                .where('assignment.area_id', 'in', dependentAreaIds)
                .where('assignment.valid_to', 'is', null)
                .where('member.role', '=', 'COORDINATOR')
                .where('member.valid_to', 'is', null)
                .where('account.status', '=', 'ACTIVE')
                .execute();
            for (const coordinator of dependentCoordinators)
                recipients.add(Number(coordinator.accountId));
        }
        const hadWaitingInspection = ref.includeProjectQcs ?? Boolean(await trx.selectFrom('inspection_request')
            .select('id')
            .where('task_id', '=', String(task.id))
            .where('status', 'in', ['WAITING', 'ON_HOLD'])
            .executeTakeFirst());
        if (hadWaitingInspection) {
            const qcs = await trx.selectFrom('project_member as member')
                .innerJoin('account as account', 'account.id', 'member.account_id')
                .select('account.id as accountId')
                .where('member.project_id', '=', task.projectId)
                .where('member.role', '=', 'QC')
                .where('member.valid_to', 'is', null)
                .where('account.status', '=', 'ACTIVE')
                .execute();
            for (const qc of qcs)
                recipients.add(Number(qc.accountId));
        }
        const content = fill(definition.template, {
            taskCode: task.taskCode,
            taskName: task.taskName,
            reason: ref.reason ?? '',
        });
        for (const recipientId of recipients) {
            await trx.insertInto('notification').values({
                recipient_id: recipientId,
                project_id: Number(task.projectId),
                event_code: event,
                object_type: definition.object,
                object_id: Number(task.id),
                content,
                needs_push: definition.push.length > 0,
            }).execute();
        }
        return;
    }
    if (event === 'CREW_REPORT_SUBMITTED') {
        if (ref.taskId === undefined)
            return;
        const task = await trx.selectFrom('task as task')
            .select([
            'task.id as id',
            'task.project_id as projectId',
            'task.area_id as areaId',
            'task.code as taskCode',
            'task.name as taskName',
        ])
            .where('task.id', '=', String(ref.taskId))
            .executeTakeFirst();
        if (!task)
            return;
        const coordinatorRows = await trx.selectFrom('area_assignment as assignment')
            .innerJoin('project_member as member', 'member.id', 'assignment.member_id')
            .innerJoin('account as account', 'account.id', 'member.account_id')
            .select('account.id as accountId')
            .where('assignment.project_id', '=', task.projectId)
            .where('assignment.area_id', '=', task.areaId)
            .where('assignment.valid_to', 'is', null)
            .where('member.role', '=', 'COORDINATOR')
            .where('member.valid_to', 'is', null)
            .where('account.status', '=', 'ACTIVE')
            .execute();
        const recipients = new Set(coordinatorRows.map((row) => Number(row.accountId)));
        if (recipients.size > 1 && ref.actorAccountId !== undefined)
            recipients.delete(ref.actorAccountId);
        const content = fill(definition.template, { taskCode: task.taskCode, taskName: task.taskName });
        for (const recipientId of recipients) {
            await trx.insertInto('notification').values({
                recipient_id: recipientId,
                project_id: Number(task.projectId),
                event_code: event,
                object_type: definition.object,
                object_id: Number(task.id),
                content,
                needs_push: definition.push.length > 0,
            }).execute();
        }
        return;
    }
    if (event === 'TASK_PASSED') {
        if (ref.taskId === undefined)
            return;
        const task = await trx.selectFrom('task')
            .select(['id', 'project_id as projectId', 'code as taskCode', 'name as taskName'])
            .where('id', '=', String(ref.taskId))
            .executeTakeFirst();
        if (!task)
            return;
        const leader = await trx.selectFrom('crew_assignment as assignment')
            .innerJoin('crew as crew', 'crew.id', 'assignment.crew_id')
            .innerJoin('project_crew as projectCrew', (join) => join
            .onRef('projectCrew.crew_id', '=', 'crew.id')
            .on('projectCrew.left_on', 'is', null))
            .innerJoin('crew_member as member', (join) => join
            .onRef('member.crew_id', '=', 'crew.id')
            .on('member.role', '=', 'LEADER')
            .on('member.valid_to', 'is', null))
            .innerJoin('account as account', (join) => join
            .onRef('account.id', '=', 'member.account_id')
            .on('account.status', '=', 'ACTIVE'))
            .select('account.id as accountId')
            .where('assignment.task_id', '=', String(task.id))
            .where('assignment.revoked_at', 'is', null)
            .where('projectCrew.project_id', '=', task.projectId)
            .executeTakeFirst();
        if (!leader)
            return;
        await trx.insertInto('notification').values({
            recipient_id: Number(leader.accountId),
            project_id: Number(task.projectId),
            event_code: event,
            object_type: definition.object,
            object_id: Number(task.id),
            content: fill(definition.template, { taskCode: task.taskCode, taskName: task.taskName }),
            needs_push: definition.push.length > 0,
        }).execute();
        return;
    }
    if (event === 'INSPECTION_RECORDED') {
        if (ref.inspectionId === undefined)
            return;
        const inspection = await trx.selectFrom('inspection as inspection')
            .innerJoin('task as task', 'task.id', 'inspection.task_id')
            .innerJoin('inspection_point as point', 'point.id', 'inspection.inspection_point_id')
            .select([
            'inspection.id as id',
            'task.id as taskId',
            'task.project_id as projectId',
            'task.area_id as areaId',
            'task.code as taskCode',
            'inspection.conclusion as conclusion',
            'point.name as pointName',
        ])
            .where('inspection.id', '=', String(ref.inspectionId))
            .executeTakeFirst();
        if (!inspection)
            return;
        const recipients = new Set();
        const leaderRows = await trx.selectFrom('crew_assignment as assignment')
            .innerJoin('crew as crew', 'crew.id', 'assignment.crew_id')
            .innerJoin('project_crew as projectCrew', (join) => join
            .onRef('projectCrew.crew_id', '=', 'crew.id')
            .on('projectCrew.left_on', 'is', null))
            .innerJoin('crew_member as member', (join) => join
            .onRef('member.crew_id', '=', 'crew.id')
            .on('member.role', '=', 'LEADER')
            .on('member.valid_to', 'is', null))
            .innerJoin('account as account', (join) => join
            .onRef('account.id', '=', 'member.account_id')
            .on('account.status', '=', 'ACTIVE'))
            .select('account.id as accountId')
            .where('assignment.task_id', '=', String(inspection.taskId))
            .where('assignment.revoked_at', 'is', null)
            .where('projectCrew.project_id', '=', inspection.projectId)
            .execute();
        for (const leader of leaderRows)
            recipients.add(Number(leader.accountId));
        const coordinatorRows = await trx.selectFrom('area_assignment as assignment')
            .innerJoin('project_member as member', 'member.id', 'assignment.member_id')
            .innerJoin('account as account', 'account.id', 'member.account_id')
            .select('account.id as accountId')
            .where('assignment.project_id', '=', inspection.projectId)
            .where('assignment.area_id', '=', inspection.areaId)
            .where('assignment.valid_to', 'is', null)
            .where('member.role', '=', 'COORDINATOR')
            .where('member.valid_to', 'is', null)
            .where('account.status', '=', 'ACTIVE')
            .execute();
        for (const coordinator of coordinatorRows)
            recipients.add(Number(coordinator.accountId));
        const content = fill(definition.template, {
            taskCode: inspection.taskCode,
            pointName: ref.pointName ?? inspection.pointName,
            conclusionLabel: ref.conclusionLabel ?? CONCLUSION_LABEL[inspection.conclusion],
        });
        for (const recipientId of recipients) {
            await trx.insertInto('notification').values({
                recipient_id: recipientId,
                project_id: Number(inspection.projectId),
                event_code: event,
                object_type: definition.object,
                object_id: Number(inspection.id),
                content,
                needs_push: definition.push.length > 0,
            }).execute();
        }
        return;
    }
    if (event === 'CONSECUTIVE_FAIL') {
        if (ref.taskId === undefined)
            return;
        const task = await trx.selectFrom('task')
            .select(['id', 'project_id as projectId', 'area_id as areaId', 'code as taskCode', 'name as taskName'])
            .where('id', '=', String(ref.taskId))
            .executeTakeFirst();
        if (!task)
            return;
        const recipients = new Set();
        const coordinatorRows = await trx.selectFrom('area_assignment as assignment')
            .innerJoin('project_member as member', 'member.id', 'assignment.member_id')
            .innerJoin('account as account', 'account.id', 'member.account_id')
            .select('account.id as accountId')
            .where('assignment.project_id', '=', task.projectId)
            .where('assignment.area_id', '=', task.areaId)
            .where('assignment.valid_to', 'is', null)
            .where('member.role', '=', 'COORDINATOR')
            .where('member.valid_to', 'is', null)
            .where('account.status', '=', 'ACTIVE')
            .execute();
        const managerRows = await trx.selectFrom('project_member as member')
            .innerJoin('account as account', 'account.id', 'member.account_id')
            .select('account.id as accountId')
            .where('member.project_id', '=', task.projectId)
            .where('member.role', '=', 'PROJECT_MANAGER')
            .where('member.valid_to', 'is', null)
            .where('account.status', '=', 'ACTIVE')
            .execute();
        for (const coordinator of coordinatorRows)
            recipients.add(Number(coordinator.accountId));
        for (const manager of managerRows)
            recipients.add(Number(manager.accountId));
        const content = fill(definition.template, {
            taskCode: task.taskCode,
            taskName: task.taskName,
            pointName: ref.pointName ?? '',
            count: ref.count ?? 0,
        });
        for (const recipientId of recipients) {
            await trx.insertInto('notification').values({
                recipient_id: recipientId,
                project_id: Number(task.projectId),
                event_code: event,
                object_type: definition.object,
                object_id: Number(task.id),
                content,
                needs_push: definition.push.length > 0,
            }).execute();
        }
        return;
    }
    if (event === 'ISSUE_ESCALATED') {
        if (ref.issueId === undefined)
            return;
        const issue = await trx.selectFrom('issue as issue')
            .innerJoin('task as task', 'task.id', 'issue.task_id')
            .select([
            'issue.id as issueId',
            'issue.content as issueContent',
            'issue.level as level',
            'issue.handler_id as handlerId',
            'task.project_id as projectId',
            'task.code as taskCode',
        ])
            .where('issue.id', '=', String(ref.issueId))
            .executeTakeFirst();
        if (!issue)
            return;
        const recipients = new Set([Number(issue.handlerId)]);
        if (ref.previousHandlerId !== undefined)
            recipients.add(ref.previousHandlerId);
        const activeAccounts = await trx.selectFrom('account')
            .select('id')
            .where('id', 'in', [...recipients].map(String))
            .where('status', '=', 'ACTIVE')
            .execute();
        const content = fill(definition.template, {
            issueContent: issue.issueContent,
            taskCode: issue.taskCode,
            levelLabel: ISSUE_LEVEL_LABEL[issue.level],
            reason: ref.reason ?? '',
        });
        for (const account of activeAccounts) {
            await trx.insertInto('notification').values({
                recipient_id: Number(account.id),
                project_id: Number(issue.projectId),
                event_code: event,
                object_type: definition.object,
                object_id: Number(issue.issueId),
                content,
                needs_push: definition.push.length > 0,
                ...(ref.occurredAt ? { created_at: ref.occurredAt } : {}),
            }).execute();
        }
        return;
    }
    if (event === 'ISSUE_OVERDUE') {
        if (ref.issueId === undefined)
            return;
        const issue = await trx.selectFrom('issue as issue')
            .innerJoin('task as task', 'task.id', 'issue.task_id')
            .select([
            'issue.id as issueId',
            'issue.content as issueContent',
            'issue.handler_id as handlerId',
            'task.project_id as projectId',
        ])
            .where('issue.id', '=', String(ref.issueId))
            .executeTakeFirst();
        if (!issue)
            return;
        const handler = await trx.selectFrom('account')
            .select('id')
            .where('id', '=', issue.handlerId)
            .where('status', '=', 'ACTIVE')
            .executeTakeFirst();
        if (!handler)
            return;
        await trx.insertInto('notification').values({
            recipient_id: Number(handler.id),
            project_id: Number(issue.projectId),
            event_code: event,
            object_type: definition.object,
            object_id: Number(issue.issueId),
            content: fill(definition.template, { issueContent: issue.issueContent, hours: ref.hours ?? 0 }),
            needs_push: definition.push.length > 0,
            ...(ref.occurredAt ? { created_at: ref.occurredAt } : {}),
        }).execute();
        return;
    }
    if (event === 'ISSUE_CONFIRM_OVERDUE') {
        if (ref.issueId === undefined || !ref.recipientAccountIds?.length)
            return;
        const issue = await trx.selectFrom('issue as issue')
            .innerJoin('task as task', 'task.id', 'issue.task_id')
            .select([
            'issue.id as issueId',
            'issue.content as issueContent',
            'task.project_id as projectId',
        ])
            .where('issue.id', '=', String(ref.issueId))
            .executeTakeFirst();
        if (!issue)
            return;
        const recipients = await trx.selectFrom('account')
            .select('id')
            .where('id', 'in', [...new Set(ref.recipientAccountIds)].map(String))
            .where('status', '=', 'ACTIVE')
            .execute();
        const content = fill(definition.template, { issueContent: issue.issueContent, hours: ref.hours ?? 0 });
        for (const recipient of recipients) {
            await trx.insertInto('notification').values({
                recipient_id: Number(recipient.id),
                project_id: Number(issue.projectId),
                event_code: event,
                object_type: definition.object,
                object_id: Number(issue.issueId),
                content,
                needs_push: definition.push.length > 0,
                ...(ref.occurredAt ? { created_at: ref.occurredAt } : {}),
            }).execute();
        }
        return;
    }
    if (event === 'ISSUE_NEW') {
        if (ref.issueId === undefined)
            return;
        const issue = await trx.selectFrom('issue as issue')
            .innerJoin('task as task', 'task.id', 'issue.task_id')
            .select([
            'issue.id as issueId',
            'issue.content as issueContent',
            'issue.handler_id as handlerId',
            'task.project_id as projectId',
            'task.code as taskCode',
        ])
            .where('issue.id', '=', String(ref.issueId))
            .executeTakeFirst();
        if (!issue)
            return;
        const recipient = await trx.selectFrom('account')
            .select('id')
            .where('id', '=', issue.handlerId)
            .where('status', '=', 'ACTIVE')
            .executeTakeFirst();
        if (!recipient)
            return;
        await trx.insertInto('notification').values({
            recipient_id: Number(issue.handlerId),
            project_id: Number(issue.projectId),
            event_code: event,
            object_type: definition.object,
            object_id: Number(issue.issueId),
            content: fill(definition.template, { taskCode: issue.taskCode, issueContent: issue.issueContent }),
            needs_push: definition.push.length > 0,
        }).execute();
        return;
    }
    if (event === 'TASK_ACCEPTED') {
        if (ref.taskId === undefined)
            return;
        const assignment = await trx
            .selectFrom('crew_assignment as assignment')
            .innerJoin('task as task', 'task.id', 'assignment.task_id')
            .innerJoin('crew as crew', 'crew.id', 'assignment.crew_id')
            .leftJoin('account as assignedBy', 'assignedBy.id', 'assignment.assigned_by')
            .select([
            'task.id as taskId',
            'task.project_id as projectId',
            'task.area_id as areaId',
            'task.code as taskCode',
            'task.name as taskName',
            'crew.name as crewName',
            'assignment.assigned_by as assignedById',
            'assignedBy.status as assignerStatus',
        ])
            .where('assignment.task_id', '=', String(ref.taskId))
            .where('assignment.revoked_at', 'is', null)
            .executeTakeFirst();
        if (!assignment)
            return;
        const coordinators = await trx.selectFrom('area_assignment as assignment')
            .innerJoin('project_member as member', 'member.id', 'assignment.member_id')
            .innerJoin('account as account', 'account.id', 'member.account_id')
            .select('member.account_id as accountId')
            .where('assignment.project_id', '=', assignment.projectId)
            .where('assignment.area_id', '=', assignment.areaId)
            .where('assignment.valid_to', 'is', null)
            .where('member.role', '=', 'COORDINATOR')
            .where('member.valid_to', 'is', null)
            .where('account.status', '=', 'ACTIVE')
            .execute();
        const areaHandlers = coordinators.length > 0
            ? coordinators
            : await trx.selectFrom('project_member as member')
                .innerJoin('account as account', 'account.id', 'member.account_id')
                .select('member.account_id as accountId')
                .where('member.project_id', '=', assignment.projectId)
                .where('member.role', '=', 'PROJECT_MANAGER')
                .where('member.valid_to', 'is', null)
                .where('account.status', '=', 'ACTIVE')
                .execute();
        const recipients = new Set(areaHandlers.map((handler) => Number(handler.accountId)));
        if (assignment.assignerStatus === 'ACTIVE')
            recipients.add(Number(assignment.assignedById));
        recipients.delete(ref.actorAccountId ?? -1);
        const content = fill(definition.template, {
            taskCode: assignment.taskCode,
            taskName: assignment.taskName,
            crewName: assignment.crewName,
        });
        for (const recipientId of recipients) {
            await trx.insertInto('notification').values({
                recipient_id: recipientId,
                project_id: Number(assignment.projectId),
                event_code: event,
                object_type: definition.object,
                object_id: Number(assignment.taskId),
                content,
                needs_push: false,
            }).execute();
        }
        return;
    }
    if (event === 'ACCEPTANCE_OVERDUE') {
        if (ref.taskId === undefined)
            return;
        const assignment = await trx
            .selectFrom('crew_assignment as assignment')
            .innerJoin('task as task', 'task.id', 'assignment.task_id')
            .innerJoin('crew as crew', 'crew.id', 'assignment.crew_id')
            .innerJoin('project_crew as projectCrew', (join) => join
            .onRef('projectCrew.project_id', '=', 'task.project_id')
            .onRef('projectCrew.crew_id', '=', 'assignment.crew_id')
            .on('projectCrew.left_on', 'is', null))
            .innerJoin('crew_member as leader', (join) => join
            .onRef('leader.crew_id', '=', 'crew.id')
            .on('leader.role', '=', 'LEADER')
            .on('leader.valid_to', 'is', null))
            .innerJoin('account as leaderAccount', (join) => join
            .onRef('leaderAccount.id', '=', 'leader.account_id')
            .on('leaderAccount.status', '=', 'ACTIVE'))
            .leftJoin('account as assigner', (join) => join
            .onRef('assigner.id', '=', 'assignment.assigned_by')
            .on('assigner.status', '=', 'ACTIVE'))
            .select([
            'task.id as taskId',
            'task.project_id as projectId',
            'task.code as taskCode',
            'task.name as taskName',
            'assignment.assigned_by as assignedById',
            'leaderAccount.id as leaderId',
            'assigner.id as activeAssignerId',
        ])
            .where('assignment.task_id', '=', String(ref.taskId))
            .where('assignment.revoked_at', 'is', null)
            .where('assignment.accepted_at', 'is', null)
            .where('task.status', '=', 'AWAITING_ACCEPTANCE')
            .where('crew.status', '=', 'ACTIVE')
            .executeTakeFirst();
        if (!assignment)
            return;
        const recipients = new Set([Number(assignment.leaderId)]);
        if (assignment.activeAssignerId !== null)
            recipients.add(Number(assignment.activeAssignerId));
        const content = fill(definition.template, {
            taskCode: assignment.taskCode,
            taskName: assignment.taskName,
            hours: ref.hours ?? 0,
        });
        for (const recipientId of recipients) {
            await trx.insertInto('notification').values({
                recipient_id: recipientId,
                project_id: Number(assignment.projectId),
                event_code: event,
                object_type: definition.object,
                object_id: Number(assignment.taskId),
                content,
                needs_push: definition.push.length > 0,
                ...(ref.occurredAt ? { created_at: ref.occurredAt } : {}),
            }).execute();
        }
        return;
    }
    if (event === 'TASK_ASSIGNED') {
        if (ref.taskId === undefined)
            return;
        const assignment = await trx
            .selectFrom('crew_assignment as assignment')
            .innerJoin('task as task', 'task.id', 'assignment.task_id')
            .innerJoin('crew as crew', 'crew.id', 'assignment.crew_id')
            .innerJoin('project_crew as projectCrew', (join) => join
            .onRef('projectCrew.crew_id', '=', 'assignment.crew_id')
            .onRef('projectCrew.project_id', '=', 'task.project_id')
            .on('projectCrew.left_on', 'is', null))
            .innerJoin('crew_member as leader', (join) => join
            .onRef('leader.crew_id', '=', 'crew.id')
            .on('leader.role', '=', 'LEADER')
            .on('leader.valid_to', 'is', null))
            .innerJoin('account as leaderAccount', (join) => join
            .onRef('leaderAccount.id', '=', 'leader.account_id')
            .on('leaderAccount.status', '=', 'ACTIVE'))
            .select([
            'task.id as taskId',
            'task.project_id as projectId',
            'task.code as taskCode',
            'task.name as taskName',
            'task.due_date as dueDate',
            'crew.name as crewName',
            'leaderAccount.id as leaderAccountId',
        ])
            .where('assignment.task_id', '=', String(ref.taskId))
            .where('assignment.revoked_at', 'is', null)
            .where('crew.status', '=', 'ACTIVE')
            .executeTakeFirst();
        if (!assignment)
            return;
        await trx.insertInto('notification').values({
            recipient_id: Number(assignment.leaderAccountId),
            project_id: Number(assignment.projectId),
            event_code: event,
            object_type: definition.object,
            object_id: Number(assignment.taskId),
            content: fill(definition.template, {
                taskCode: assignment.taskCode,
                taskName: assignment.taskName,
                crewName: assignment.crewName,
                dueDate: formatVietnameseDate(assignment.dueDate),
            }),
            needs_push: definition.push.length > 0,
        }).execute();
        return;
    }
    if (event === 'CREW_LEADER_CHANGED') {
        if (ref.crewId === undefined || ref.newLeaderAccountId === undefined)
            return;
        const [crew, newLeader] = await Promise.all([
            trx.selectFrom('crew').select('name').where('id', '=', String(ref.crewId)).executeTakeFirst(),
            trx.selectFrom('account').select(['id', 'full_name']).where('id', '=', String(ref.newLeaderAccountId)).where('status', '=', 'ACTIVE').executeTakeFirst(),
        ]);
        if (!crew || !newLeader)
            return;
        const content = fill(definition.template, {
            newLeaderName: ref.newLeaderName ?? newLeader.full_name,
            crewName: ref.crewName ?? crew.name,
        });
        await trx.insertInto('notification').values({
            recipient_id: Number(newLeader.id),
            project_id: null,
            event_code: event,
            object_type: definition.object,
            object_id: ref.crewId,
            content,
            needs_push: definition.push.length > 0,
        }).execute();
        const tasks = await trx.selectFrom('crew_assignment as assignment')
            .innerJoin('task as task', 'task.id', 'assignment.task_id')
            .select(['task.project_id as projectId', 'task.area_id as areaId'])
            .distinct()
            .where('assignment.crew_id', '=', String(ref.crewId))
            .where('assignment.revoked_at', 'is', null)
            .where('task.status', 'not in', ['COMPLETED', 'CANCELLED'])
            .execute();
        const recipients = new Map();
        for (const task of tasks) {
            const projectId = Number(task.projectId);
            const areaId = Number(task.areaId);
            const coordinators = await trx.selectFrom('area_assignment as assignment')
                .innerJoin('project_member as member', 'member.id', 'assignment.member_id')
                .innerJoin('account as account', 'account.id', 'member.account_id')
                .select('member.account_id as accountId')
                .where('assignment.project_id', '=', String(projectId))
                .where('assignment.area_id', '=', String(areaId))
                .where('assignment.valid_to', 'is', null)
                .where('member.role', '=', 'COORDINATOR')
                .where('member.valid_to', 'is', null)
                .where('account.status', '=', 'ACTIVE')
                .execute();
            const handlers = coordinators.length
                ? coordinators
                : await trx.selectFrom('project_member as member')
                    .innerJoin('account as account', 'account.id', 'member.account_id')
                    .select('member.account_id as accountId')
                    .where('member.project_id', '=', String(projectId))
                    .where('member.role', '=', 'PROJECT_MANAGER')
                    .where('member.valid_to', 'is', null)
                    .where('account.status', '=', 'ACTIVE')
                    .execute();
            for (const handler of handlers) {
                const accountId = Number(handler.accountId);
                if (accountId === Number(newLeader.id))
                    continue;
                recipients.set(`${accountId}:${projectId}`, { accountId, projectId });
            }
        }
        for (const recipient of recipients.values()) {
            await trx.insertInto('notification').values({
                recipient_id: recipient.accountId,
                project_id: recipient.projectId,
                event_code: event,
                object_type: definition.object,
                object_id: ref.crewId,
                content,
                needs_push: definition.push.length > 0,
            }).execute();
        }
        return;
    }
    if (event === 'ACCOUNT_LOCKED_WITH_HOLDINGS') {
        if (ref.accountId === undefined || ref.projectId === undefined)
            return;
        const managers = await trx
            .selectFrom('project_member as member')
            .innerJoin('account as account', 'account.id', 'member.account_id')
            .select('member.account_id as accountId')
            .where('member.project_id', '=', String(ref.projectId))
            .where('member.role', '=', 'PROJECT_MANAGER')
            .where('member.valid_to', 'is', null)
            .where('account.status', '=', 'ACTIVE')
            .execute();
        const content = fill(definition.template, { accountName: ref.accountName ?? '', holdingSummary: ref.holdingSummary ?? '' });
        const recipients = [...new Set(managers.map((manager) => Number(manager.accountId)))];
        for (const recipientId of recipients) {
            await trx.insertInto('notification').values({
                recipient_id: recipientId,
                project_id: ref.projectId,
                event_code: event,
                object_type: definition.object,
                object_id: ref.accountId,
                content,
                needs_push: definition.push.length > 0,
            }).execute();
        }
        return;
    }
    if (event === 'CATALOG_SUBMITTED' || event === 'CATALOG_ISSUED' || event === 'CATALOG_RETURNED') {
        if (ref.catalogVersionId === undefined)
            return;
        const version = await trx
            .selectFrom('catalog_version as version')
            .innerJoin('work_type as workType', 'workType.id', 'version.work_type_id')
            .select([
            'version.id as id',
            'version.drafted_by as draftedBy',
            'version.version_no as versionNo',
            'workType.project_id as projectId',
            'workType.code as workTypeCode',
            'workType.name as workTypeName',
        ])
            .where('version.id', '=', String(ref.catalogVersionId))
            .executeTakeFirst();
        if (!version)
            return;
        const recipients = event === 'CATALOG_SUBMITTED'
            ? (await trx
                .selectFrom('project_member as member')
                .innerJoin('account as account', 'account.id', 'member.account_id')
                .select('member.account_id as accountId')
                .where('member.project_id', '=', version.projectId)
                .where('member.role', '=', 'PROJECT_MANAGER')
                .where('member.valid_to', 'is', null)
                .where('account.status', '=', 'ACTIVE')
                .execute()).map((row) => Number(row.accountId))
            : (await trx.selectFrom('account').select('id').where('id', '=', version.draftedBy).where('status', '=', 'ACTIVE').execute())
                .map((row) => Number(row.id));
        const content = fill(definition.template, {
            workTypeCode: version.workTypeCode,
            workTypeName: version.workTypeName,
            versionNo: Number(version.versionNo),
            reason: ref.reason ?? '',
        });
        for (const recipientId of new Set(recipients)) {
            await trx.insertInto('notification').values({
                recipient_id: recipientId,
                project_id: Number(version.projectId),
                event_code: event,
                object_type: definition.object,
                object_id: Number(version.id),
                content,
                needs_push: definition.push.length > 0,
            }).execute();
        }
        return;
    }
    if (event === 'ISSUE_TRANSFERRED') {
        if (ref.issueId === undefined)
            return;
        const issue = await trx
            .selectFrom('issue as issue')
            .innerJoin('task as task', 'task.id', 'issue.task_id')
            .select(['issue.id as issueId', 'issue.handler_id as recipientId', 'issue.content as content', 'task.project_id as projectId', 'task.code as taskCode'])
            .where('issue.id', '=', String(ref.issueId))
            .executeTakeFirst();
        if (!issue)
            return;
        const recipient = await trx.selectFrom('account').select('id').where('id', '=', issue.recipientId).where('status', '=', 'ACTIVE').executeTakeFirst();
        if (!recipient)
            return;
        await trx.insertInto('notification').values({
            recipient_id: Number(issue.recipientId),
            project_id: Number(issue.projectId),
            event_code: event,
            object_type: definition.object,
            object_id: issue.issueId,
            content: fill(definition.template, { issueContent: issue.content, taskCode: issue.taskCode }),
            needs_push: definition.push.length > 0,
        }).execute();
    }
    if (event === 'EXCEPTION_REQUESTED') {
        if (ref.exceptionId === undefined)
            return;
        const exception = await trx.selectFrom('start_exception as exception')
            .innerJoin('task as task', 'task.id', 'exception.task_id')
            .select([
            'exception.id as id',
            'task.project_id as projectId',
            'task.area_id as areaId',
            'task.code as taskCode',
            'task.name as taskName',
        ])
            .where('exception.id', '=', String(ref.exceptionId))
            .executeTakeFirst();
        if (!exception)
            return;
        const [managers, coordinators] = await Promise.all([
            trx.selectFrom('project_member as member')
                .innerJoin('account as account', 'account.id', 'member.account_id')
                .select('member.account_id as accountId')
                .where('member.project_id', '=', exception.projectId)
                .where('member.role', '=', 'PROJECT_MANAGER')
                .where('member.valid_to', 'is', null)
                .where('account.status', '=', 'ACTIVE')
                .execute(),
            trx.selectFrom('area_assignment as assignment')
                .innerJoin('project_member as member', 'member.id', 'assignment.member_id')
                .innerJoin('account as account', 'account.id', 'member.account_id')
                .select('member.account_id as accountId')
                .where('assignment.project_id', '=', exception.projectId)
                .where('assignment.area_id', '=', exception.areaId)
                .where('assignment.valid_to', 'is', null)
                .where('member.role', '=', 'COORDINATOR')
                .where('member.valid_to', 'is', null)
                .where('account.status', '=', 'ACTIVE')
                .execute(),
        ]);
        const recipients = new Set([
            ...managers.map((row) => Number(row.accountId)),
            ...coordinators.map((row) => Number(row.accountId)),
        ]);
        const content = fill(definition.template, { taskCode: exception.taskCode, taskName: exception.taskName });
        for (const recipientId of recipients) {
            await trx.insertInto('notification').values({
                recipient_id: recipientId,
                project_id: Number(exception.projectId),
                event_code: event,
                object_type: definition.object,
                object_id: Number(exception.id),
                content,
                needs_push: definition.push.length > 0,
            }).execute();
        }
        return;
    }
    if (event === 'ISSUE_RESOLVED') {
        if (ref.issueId === undefined)
            return;
        const issue = await trx.selectFrom('issue as issue')
            .innerJoin('task as task', 'task.id', 'issue.task_id')
            .select([
            'issue.id as issueId',
            'issue.content as issueContent',
            'issue.resolution as resolution',
            'task.project_id as projectId',
        ])
            .where('issue.id', '=', String(ref.issueId))
            .executeTakeFirst();
        if (!issue)
            return;
        const recipientIds = [...new Set(ref.recipientAccountIds ?? [])];
        if (recipientIds.length === 0)
            return;
        const recipients = await trx.selectFrom('account')
            .select('id')
            .where('id', 'in', recipientIds.map(String))
            .where('status', '=', 'ACTIVE')
            .execute();
        const content = fill(definition.template, {
            issueContent: issue.issueContent,
            resolution: issue.resolution ?? '',
        });
        for (const recipient of recipients) {
            await trx.insertInto('notification').values({
                recipient_id: Number(recipient.id),
                project_id: Number(issue.projectId),
                event_code: event,
                object_type: definition.object,
                object_id: Number(issue.issueId),
                content,
                needs_push: definition.push.length > 0,
            }).execute();
        }
        return;
    }
    if (event === 'ISSUE_REJECTED') {
        if (ref.issueId === undefined)
            return;
        const issue = await trx.selectFrom('issue as issue')
            .innerJoin('task as task', 'task.id', 'issue.task_id')
            .select([
            'issue.id as issueId',
            'issue.content as issueContent',
            'issue.handler_id as handlerId',
            'task.project_id as projectId',
        ])
            .where('issue.id', '=', String(ref.issueId))
            .executeTakeFirst();
        if (!issue)
            return;
        const recipient = await trx.selectFrom('account')
            .select('id')
            .where('id', '=', issue.handlerId)
            .where('status', '=', 'ACTIVE')
            .executeTakeFirst();
        if (!recipient)
            return;
        await trx.insertInto('notification').values({
            recipient_id: Number(recipient.id),
            project_id: Number(issue.projectId),
            event_code: event,
            object_type: definition.object,
            object_id: Number(issue.issueId),
            content: fill(definition.template, { issueContent: issue.issueContent, reason: ref.reason ?? '' }),
            needs_push: definition.push.length > 0,
        }).execute();
        return;
    }
    if (event === 'BLOCKING_ISSUE_CLOSED') {
        if (ref.issueId === undefined)
            return;
        const issue = await trx.selectFrom('issue as issue')
            .innerJoin('task as task', 'task.id', 'issue.task_id')
            .leftJoin('crew_assignment as assignment', (join) => join
            .onRef('assignment.task_id', '=', 'task.id')
            .on('assignment.revoked_at', 'is', null))
            .select([
            'issue.is_blocking as isBlocking',
            'issue.content as issueContent',
            'task.id as taskId',
            'task.project_id as projectId',
            'task.code as taskCode',
            'assignment.crew_id as crewId',
        ])
            .where('issue.id', '=', String(ref.issueId))
            .executeTakeFirst();
        if (!issue?.isBlocking || issue.crewId === null)
            return;
        const leaders = await trx.selectFrom('crew_member as member')
            .innerJoin('project_crew as projectCrew', (join) => join
            .onRef('projectCrew.crew_id', '=', 'member.crew_id')
            .on('projectCrew.project_id', '=', String(issue.projectId))
            .on('projectCrew.left_on', 'is', null))
            .innerJoin('account as account', 'account.id', 'member.account_id')
            .select('account.id')
            .where('member.crew_id', '=', String(issue.crewId))
            .where('member.role', '=', 'LEADER')
            .where('member.valid_to', 'is', null)
            .where('account.status', '=', 'ACTIVE')
            .execute();
        const content = fill(definition.template, { issueContent: issue.issueContent, taskCode: issue.taskCode });
        for (const leader of leaders) {
            await trx.insertInto('notification').values({
                recipient_id: Number(leader.id),
                project_id: Number(issue.projectId),
                event_code: event,
                object_type: definition.object,
                object_id: Number(issue.taskId),
                content,
                needs_push: definition.push.length > 0,
            }).execute();
        }
        return;
    }
    if (event === 'ISSUE_ACCEPTED') {
        if (ref.issueId === undefined)
            return;
        const issue = await trx.selectFrom('issue as issue')
            .innerJoin('task as task', 'task.id', 'issue.task_id')
            .select([
            'issue.id as issueId',
            'issue.content as issueContent',
            'task.project_id as projectId',
        ])
            .where('issue.id', '=', String(ref.issueId))
            .executeTakeFirst();
        if (!issue)
            return;
        const recipients = [...new Set(ref.recipientAccountIds ?? [])];
        if (recipients.length === 0)
            return;
        const activeAccounts = await trx.selectFrom('account')
            .select('id')
            .where('id', 'in', recipients.map(String))
            .where('status', '=', 'ACTIVE')
            .execute();
        const content = fill(definition.template, { issueContent: issue.issueContent });
        for (const account of activeAccounts) {
            await trx.insertInto('notification').values({
                recipient_id: Number(account.id),
                project_id: Number(issue.projectId),
                event_code: event,
                object_type: definition.object,
                object_id: Number(issue.issueId),
                content,
                needs_push: definition.push.length > 0,
            }).execute();
        }
        return;
    }
    if (event === 'EXCEPTION_DECIDED') {
        if (ref.exceptionId === undefined)
            return;
        const exception = await trx.selectFrom('start_exception as exception')
            .innerJoin('task as task', 'task.id', 'exception.task_id')
            .select([
            'exception.requested_by as requesterId',
            'exception.status as status',
            'exception.decision_note as decisionNote',
            'task.id as taskId',
            'task.project_id as projectId',
            'task.code as taskCode',
        ])
            .where('exception.id', '=', String(ref.exceptionId))
            .executeTakeFirst();
        if (!exception)
            return;
        const requester = await trx.selectFrom('account')
            .select('id')
            .where('id', '=', exception.requesterId)
            .where('status', '=', 'ACTIVE')
            .executeTakeFirst();
        if (!requester)
            return;
        await trx.insertInto('notification').values({
            recipient_id: Number(requester.id),
            project_id: Number(exception.projectId),
            event_code: event,
            object_type: definition.object,
            object_id: Number(exception.taskId),
            content: fill(definition.template, {
                taskCode: exception.taskCode,
                decisionLabel: EXCEPTION_STATUS_LABEL[exception.status],
                note: exception.decisionNote ?? '',
            }),
            needs_push: definition.push.length > 0,
        }).execute();
    }
}
async function loadTaskCrewLeaders(trx, taskId) {
    const leaders = await trx.selectFrom('task as task')
        .innerJoin('crew_assignment as assignment', (join) => join
        .onRef('assignment.task_id', '=', 'task.id')
        .on('assignment.revoked_at', 'is', null))
        .innerJoin('crew_member as member', (join) => join
        .onRef('member.crew_id', '=', 'assignment.crew_id')
        .on('member.role', '=', 'LEADER')
        .on('member.valid_to', 'is', null))
        .innerJoin('account as account', (join) => join
        .onRef('account.id', '=', 'member.account_id')
        .on('account.status', '=', 'ACTIVE'))
        .select('account.id as accountId')
        .where('task.id', '=', String(taskId))
        .execute();
    return [...new Set(leaders.map((leader) => Number(leader.accountId)))];
}
function fill(template, vars) {
    return template.replace(/\{([a-zA-Z]+)\}/g, (_match, key) => String(vars[key] ?? ''));
}
function formatVietnameseDate(value) {
    if (typeof value === 'string') {
        const date = value.slice(0, 10);
        return `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`;
    }
    const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Ho_Chi_Minh',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
    }).formatToParts(value);
    const datePart = (type) => parts.find((part) => part.type === type)?.value ?? '';
    return `${datePart('day')}/${datePart('month')}/${datePart('year')}`;
}
function formatVietnameseDateTime(value) {
    const date = value instanceof Date ? value : new Date(value);
    const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Ho_Chi_Minh',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
    }).formatToParts(date);
    const part = (type) => parts.find((item) => item.type === type)?.value ?? '';
    return `${part('hour')}:${part('minute')} ${part('day')}/${part('month')}/${part('year')}`;
}
