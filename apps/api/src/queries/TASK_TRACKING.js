import { CREW_CARD_NOTE } from '@vinacon/shared';
import { sql } from 'kysely';
import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
import { parseIdList } from './parse-id-list';
export const TASK_TRACKING = async (ctx, params) => {
    const project = await db
        .selectFrom('project')
        .select('id')
        .where('id', '=', String(params.projectId))
        .executeTakeFirst();
    if (!project)
        throw new ApiError('NOT_FOUND', 'Không tìm thấy dự án');
    const coordinatorAreaIds = ctx.actingRole === 'COORDINATOR' && params.myAreasOnly !== false
        ? [...(ctx.projects.get(params.projectId)?.areaIds ?? [])]
        : null;
    if (coordinatorAreaIds?.length === 0)
        return { items: [], total: 0 };
    const requestedTaskIds = parseIdList(params.ids);
    if (requestedTaskIds?.length === 0)
        return { items: [], total: 0 };
    const filtered = makeFilteredQuery(params, coordinatorAreaIds, requestedTaskIds);
    const count = await filtered
        .select((eb) => eb.fn.countAll().as('total'))
        .executeTakeFirstOrThrow();
    const total = Number(count.total);
    let rowsQuery = makeFilteredQuery(params, coordinatorAreaIds, requestedTaskIds)
        .select([
        'task.id as id',
        'task.code as code',
        'task.name as name',
        'task.area_id as areaId',
        'area.code as areaCode',
        'area.name as areaName',
        'tracking.section_id as sectionId',
        'task.work_type_id as workTypeId',
        'tracking.crew_id as crewId',
        'crew.name as crewName',
        'task.status as status',
        'task.planned_start_date as plannedStartDate',
        'tracking.effective_due_date as effectiveDueDate',
        'task.due_date as dueDate',
        'task.suspended_days as suspendedDays',
        'task.progress_step as progressStep',
        'task.cumulative_quantity as cumulativeQuantity',
        'task.planned_quantity as plannedQuantity',
        'task.unit as unit',
        'tracking.is_due_soon as isDueSoon',
        'tracking.is_overdue as isOverdue',
        'tracking.open_blocking_issues as openBlockingIssues',
        'tracking.oldest_blocking_days as oldestBlockingDays',
        'tracking.oldest_blocking_content as oldestBlockingContent',
        'tracking.acceptance_overdue as acceptanceOverdue',
        'tracking.inspection_wait_overdue as inspectionWaitOverdue',
        'tracking.consecutive_fail_reached as consecutiveFailReached',
    ]);
    if (params.warningsFirst) {
        rowsQuery = rowsQuery.orderBy(sql `CASE WHEN ${sql.ref('tracking.is_overdue')}
      OR ${sql.ref('tracking.is_due_soon')}
      OR coalesce(${sql.ref('tracking.open_blocking_issues')}, 0) > 0
      OR ${sql.ref('tracking.acceptance_overdue')}
      OR ${sql.ref('tracking.inspection_wait_overdue')}
      OR ${sql.ref('tracking.consecutive_fail_reached')} THEN 0 ELSE 1 END`, 'asc');
    }
    const rows = await rowsQuery
        .orderBy('task.code', 'asc')
        .limit(params.pageSize)
        .offset((params.page - 1) * params.pageSize)
        .execute();
    if (rows.length === 0)
        return { items: [], total };
    const taskIds = rows.map((row) => String(row.id));
    const [defects, suspensions] = await Promise.all([
        db
            .selectFrom('inspection as inspection')
            .innerJoin('criterion_result as result', 'result.inspection_id', 'inspection.id')
            .innerJoin('inspection_criterion as criterion', 'criterion.id', 'result.criterion_id')
            .select([
            'inspection.task_id as taskId',
            'inspection.id as inspectionId',
            'criterion.content as criterion',
            'result.defect_description as description',
        ])
            .where('inspection.task_id', 'in', taskIds)
            .where('inspection.conclusion', '=', 'FAIL')
            .where('inspection.apply_status', '!=', 'NOT_APPLIED')
            .where('result.result', '=', 'FAIL')
            .orderBy('inspection.recorded_at', 'desc')
            .orderBy('inspection.id', 'desc')
            .orderBy('criterion.sort_order', 'asc')
            .execute(),
        db
            .selectFrom('task_status_history')
            .select(['task_id as taskId', 'reason'])
            .where('task_id', 'in', taskIds)
            .where('action', '=', 'SUSPEND')
            .orderBy('id', 'desc')
            .execute(),
    ]);
    const defectByTask = new Map();
    for (const defect of defects) {
        const key = String(defect.taskId);
        if (!defectByTask.has(key)) {
            defectByTask.set(key, {
                inspectionId: Number(defect.inspectionId),
                criterion: defect.criterion,
                description: defect.description ?? '',
            });
        }
    }
    const suspendReasonByTask = new Map();
    for (const suspension of suspensions) {
        const key = String(suspension.taskId);
        if (suspension.reason && !suspendReasonByTask.has(key))
            suspendReasonByTask.set(key, suspension.reason);
    }
    const items = rows.map((row) => {
        const status = row.status;
        const taskId = String(row.id);
        const attention = [];
        if (row.acceptanceOverdue)
            attention.push('ACCEPTANCE_OVERDUE');
        if (row.inspectionWaitOverdue)
            attention.push('INSPECTION_WAIT_OVERDUE');
        if (row.consecutiveFailReached)
            attention.push('CONSECUTIVE_FAIL');
        return {
            id: Number(row.id),
            code: row.code,
            name: row.name,
            areaId: Number(row.areaId),
            areaCode: row.areaCode,
            areaName: row.areaName,
            sectionId: Number(row.sectionId),
            workTypeId: Number(row.workTypeId),
            crewId: row.crewId === null ? null : Number(row.crewId),
            crewName: row.crewName,
            status,
            plannedStartDate: formatDate(row.plannedStartDate),
            effectiveDueDate: formatDate(row.effectiveDueDate ?? row.dueDate),
            dueDate: formatDate(row.dueDate),
            suspendedDays: Number(row.suspendedDays),
            progressStep: row.progressStep,
            cumulativeQuantity: Number(row.cumulativeQuantity),
            plannedQuantity: row.plannedQuantity === null ? null : Number(row.plannedQuantity),
            unit: row.unit,
            warnings: {
                dueSoon: Boolean(row.isDueSoon),
                overdue: Boolean(row.isOverdue),
                blockingIssue: Number(row.openBlockingIssues ?? 0) > 0
                    ? { content: row.oldestBlockingContent ?? '', daysOpen: Number(row.oldestBlockingDays ?? 0) }
                    : null,
                attention,
            },
            firstDefect: status === 'REWORK_REQUIRED' ? defectByTask.get(taskId) ?? null : null,
            suspendReason: status === 'SUSPENDED' ? suspendReasonByTask.get(taskId) ?? null : null,
            cardNote: CREW_CARD_NOTE[status] ?? null,
        };
    });
    return { items, total };
};
function makeFilteredQuery(params, coordinatorAreaIds, taskIds) {
    let query = db
        .selectFrom('v_task_tracking as tracking')
        .innerJoin('task as task', 'task.id', 'tracking.task_id')
        .innerJoin('area as area', 'area.id', 'task.area_id')
        .leftJoin('crew as crew', 'crew.id', 'tracking.crew_id')
        .where('tracking.project_id', '=', String(params.projectId));
    if (taskIds !== null)
        query = query.where('task.id', 'in', taskIds);
    if (coordinatorAreaIds !== null)
        query = query.where('task.area_id', 'in', coordinatorAreaIds.map(String));
    if (params.sectionId !== undefined)
        query = query.where('tracking.section_id', '=', String(params.sectionId));
    if (params.areaId !== undefined)
        query = query.where('task.area_id', '=', String(params.areaId));
    if (params.crewId !== undefined)
        query = query.where('tracking.crew_id', '=', String(params.crewId));
    if (params.workTypeId !== undefined)
        query = query.where('task.work_type_id', '=', String(params.workTypeId));
    if (params.status !== undefined)
        query = query.where('task.status', '=', params.status);
    if (params.from !== undefined)
        query = query.where(sql `${sql.ref('tracking.effective_due_date')}::date >= ${params.from}::date`);
    if (params.to !== undefined)
        query = query.where(sql `${sql.ref('tracking.effective_due_date')}::date <= ${params.to}::date`);
    if (params.q?.trim()) {
        const pattern = `%${params.q.trim()}%`;
        query = query.where((eb) => eb.or([eb('task.code', 'ilike', pattern), eb('task.name', 'ilike', pattern)]));
    }
    if (params.warning === 'OVERDUE')
        query = query.where('tracking.is_overdue', '=', true);
    if (params.warning === 'DUE_SOON')
        query = query.where('tracking.is_due_soon', '=', true);
    if (params.warning === 'BLOCKING_ISSUE')
        query = query.where(sql `coalesce(${sql.ref('tracking.open_blocking_issues')}, 0) > 0`);
    if (params.warning === 'ATTENTION') {
        query = query.where((eb) => eb.or([
            eb('tracking.acceptance_overdue', '=', true),
            eb('tracking.inspection_wait_overdue', '=', true),
            eb('tracking.consecutive_fail_reached', '=', true),
        ]));
    }
    return query;
}
function formatDate(value) {
    return value instanceof Date
        ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(value)
        : value.slice(0, 10);
}
