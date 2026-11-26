import { CHECKLIST_GROUP_LABEL, EXCEPTION_STATUSES, TASK_STATUS_LABEL } from '@vinacon/shared';
import { sql } from 'kysely';
import { db } from '../db/kysely';
import { TASK_START_BLOCKERS } from './TASK_START_BLOCKERS';
import { parseIdList } from './parse-id-list';
export const EXCEPTIONS = async (ctx, params) => {
    const requestedExceptionIds = parseIdList(params.ids);
    if (requestedExceptionIds?.length === 0)
        return [];
    const project = ctx.projects.get(params.projectId);
    if (!project)
        return [];
    const role = ctx.actingRole;
    if (role !== 'PROJECT_MANAGER' && role !== 'COORDINATOR' && role !== 'CREW_LEADER')
        return [];
    const isProjectManager = role === 'PROJECT_MANAGER';
    const areaIds = project.roles.has('COORDINATOR') ? [...project.areaIds].map(String) : [];
    const crewIds = project.roles.has('CREW_LEADER') ? [...project.crewIds].map(String) : [];
    if (!isProjectManager && areaIds.length === 0 && crewIds.length === 0)
        return [];
    let query = db.selectFrom('start_exception as exception')
        .innerJoin('task as task', 'task.id', 'exception.task_id')
        .innerJoin('area as area', 'area.id', 'task.area_id')
        .innerJoin('crew_assignment as assignment', 'assignment.id', 'exception.assignment_id')
        .innerJoin('crew as crew', 'crew.id', 'assignment.crew_id')
        .innerJoin('account as requester', 'requester.id', 'exception.requested_by')
        .leftJoin('account as decider', 'decider.id', 'exception.decided_by')
        .select([
        'exception.id as id',
        'exception.status as status',
        'exception.requested_at as requestedAt',
        'exception.reason as reason',
        'exception.risk as risk',
        'exception.mitigation as mitigation',
        'exception.decided_at as decidedAt',
        'exception.decision_note as decisionNote',
        'exception.closed_at as closedAt',
        'exception.close_reason as closeReason',
        'task.id as taskId',
        'task.code as taskCode',
        'task.name as taskName',
        'area.code as areaCode',
        'area.name as areaName',
        'crew.name as crewName',
        'requester.full_name as requestedByName',
        'decider.full_name as decidedByName',
    ])
        .where('task.project_id', '=', String(params.projectId));
    if (!isProjectManager) {
        query = query.where((eb) => eb.or([
            ...(areaIds.length > 0 ? [eb('task.area_id', 'in', areaIds)] : []),
            ...(crewIds.length > 0 ? [eb('assignment.crew_id', 'in', crewIds)] : []),
        ]));
    }
    if (requestedExceptionIds !== null)
        query = query.where('exception.id', 'in', requestedExceptionIds);
    if (params.status) {
        query = query.where('exception.status', '=', params.status);
    }
    else if (params.view === 'OPEN') {
        query = query.where('exception.status', '=', EXCEPTION_STATUSES[0]);
    }
    else if (params.view === 'PROCESSED') {
        query = query.where('exception.status', 'in', EXCEPTION_STATUSES.slice(1));
    }
    const rows = await query
        .orderBy(sql `case when ${sql.ref('exception.status')} = ${sql.val(EXCEPTION_STATUSES[0])} then 0 else 1 end`, 'asc')
        .orderBy(sql `case when ${sql.ref('exception.status')} = ${sql.val(EXCEPTION_STATUSES[0])} then ${sql.ref('exception.requested_at')} end`, 'asc')
        .orderBy(sql `case when ${sql.ref('exception.status')} <> ${sql.val(EXCEPTION_STATUSES[0])} then coalesce(${sql.ref('exception.decided_at')}, ${sql.ref('exception.closed_at')}, ${sql.ref('exception.requested_at')}) end`, 'desc')
        .orderBy('exception.id', 'desc')
        .execute();
    if (rows.length === 0)
        return [];
    const exceptionIds = rows.map((row) => String(row.id));
    const itemRows = await db.selectFrom('start_exception_item as exceptionItem')
        .leftJoin('checklist_item as checklistItem', 'checklistItem.id', 'exceptionItem.checklist_item_id')
        .leftJoin('task as predecessor', 'predecessor.id', 'exceptionItem.predecessor_task_id')
        .select([
        'exceptionItem.exception_id as exceptionId',
        'exceptionItem.checklist_item_id as checklistItemId',
        'exceptionItem.predecessor_task_id as predecessorTaskId',
        'checklistItem.item_group as checklistGroup',
        'checklistItem.content as checklistContent',
        'predecessor.code as predecessorCode',
        'predecessor.name as predecessorName',
        'predecessor.status as predecessorStatus',
    ])
        .where('exceptionItem.exception_id', 'in', exceptionIds)
        .orderBy('exceptionItem.id')
        .execute();
    const itemsByException = new Map();
    for (const item of itemRows) {
        const key = String(item.exceptionId);
        const items = itemsByException.get(key) ?? [];
        if (item.checklistItemId !== null && item.checklistGroup !== null && item.checklistContent !== null) {
            items.push({
                kind: 'CHECKLIST',
                refId: Number(item.checklistItemId),
                description: `${CHECKLIST_GROUP_LABEL[item.checklistGroup]} – ${item.checklistContent}`,
            });
        }
        else if (item.predecessorTaskId !== null && item.predecessorCode !== null && item.predecessorName !== null && item.predecessorStatus !== null) {
            items.push({
                kind: 'PREDECESSOR',
                refId: Number(item.predecessorTaskId),
                description: `Việc tiền nhiệm – ${item.predecessorCode} ${item.predecessorName}: ${TASK_STATUS_LABEL[item.predecessorStatus]}`,
            });
        }
        itemsByException.set(key, items);
    }
    return Promise.all(rows.map(async (row) => {
        const items = itemsByException.get(String(row.id)) ?? [];
        const blockers = await TASK_START_BLOCKERS(ctx, { taskId: Number(row.taskId) });
        const requestedItems = new Set(items.map((item) => `${item.kind}:${item.refId}`));
        const stillBlocking = row.status === EXCEPTION_STATUSES[0]
            ? blockers.filter((blocker) => !requestedItems.has(`${blocker.kind}:${blocker.refId}`))
            : blockers;
        return {
            id: Number(row.id),
            taskId: Number(row.taskId),
            taskCode: row.taskCode,
            taskName: row.taskName,
            areaCode: row.areaCode,
            areaName: row.areaName,
            crewName: row.crewName,
            requestedByName: row.requestedByName,
            requestedAt: toIsoDateTime(row.requestedAt),
            status: row.status,
            reason: row.reason,
            risk: row.risk,
            mitigation: row.mitigation,
            decidedByName: row.decidedByName,
            decidedAt: row.decidedAt === null ? null : toIsoDateTime(row.decidedAt),
            decisionNote: row.decisionNote,
            closedAt: row.closedAt === null ? null : toIsoDateTime(row.closedAt),
            closeReason: row.closeReason,
            items,
            stillBlocking,
        };
    }));
};
function toIsoDateTime(value) {
    return value instanceof Date ? value.toISOString() : String(value);
}
