import { CHECKLIST_GROUP_LABEL, TASK_STATUS_LABEL } from '@vinacon/shared';
import { db } from '../db/kysely';
import { TASK_START_BLOCKERS } from './TASK_START_BLOCKERS';
export const EXCEPTIONS = async (ctx, params) => {
    if (!ctx.projects.get(params.projectId)?.roles.has('PROJECT_MANAGER'))
        return [];
    const rows = await db.selectFrom('start_exception as exception')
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
        'task.id as taskId',
        'task.code as taskCode',
        'task.name as taskName',
        'area.code as areaCode',
        'area.name as areaName',
        'crew.name as crewName',
        'requester.full_name as requestedByName',
        'decider.full_name as decidedByName',
    ])
        .where('task.project_id', '=', String(params.projectId))
        .where('exception.status', '=', params.status)
        .orderBy('exception.requested_at', 'desc')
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
        const stillBlocking = row.status === 'PENDING'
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
            items,
            stillBlocking,
        };
    }));
};
function toIsoDateTime(value) {
    return value instanceof Date ? value.toISOString() : String(value);
}
