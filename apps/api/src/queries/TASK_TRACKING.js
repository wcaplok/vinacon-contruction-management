import { CREW_CARD_NOTE, PROCESSED_TASK_STATUSES, TASK_STATUS_LIFECYCLE_ORDER } from '@vinacon/shared';
import { sql } from 'kysely';
import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
import { parseIdList } from './parse-id-list';
import { loadTaskHealthForTracking, matchesTaskHealthReasonFilter } from './OVERVIEW';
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
    const emptyResult = { items: [], total: 0, viewCounts: { open: 0, processed: 0, total: 0 } };
    if (coordinatorAreaIds?.length === 0)
        return emptyResult;
    const requestedTaskIds = parseIdList(params.ids);
    if (requestedTaskIds?.length === 0)
        return emptyResult;
    const view = params.view ?? 'ALL';
    let effectiveTaskIds = requestedTaskIds;
    let viewCounts;
    let healthByTaskId = null;
    if (params.reason !== undefined) {
        const candidates = await makeFilteredQuery(params, coordinatorAreaIds, requestedTaskIds)
            .select(['task.id as id', 'task.status as status'])
            .execute();
        const candidateIds = candidates.map((row) => String(row.id));
        healthByTaskId = await loadTaskHealthForTracking(params.projectId, candidateIds);
        const matchingCandidates = candidates.filter((row) => {
            const health = healthByTaskId?.get(String(row.id));
            return health ? matchesTaskHealthReasonFilter(health, params.reason) : false;
        });
        effectiveTaskIds = matchingCandidates.map((row) => String(row.id));
        const processedStatuses = new Set(PROCESSED_TASK_STATUSES);
        const open = matchingCandidates.filter((row) => !processedStatuses.has(row.status)).length;
        const processed = matchingCandidates.length - open;
        viewCounts = { open, processed, total: matchingCandidates.length };
    }
    else {
        const filtered = makeFilteredQuery(params, coordinatorAreaIds, requestedTaskIds);
        const processedStatusValues = sql.join(PROCESSED_TASK_STATUSES.map((status) => sql.val(status)));
        const count = await filtered.select([
            sql `count(*) filter (where ${sql.ref('task.status')} not in (${processedStatusValues}))::int`.as('open'),
            sql `count(*) filter (where ${sql.ref('task.status')} in (${processedStatusValues}))::int`.as('processed'),
            sql `count(*)::int`.as('total'),
        ]).executeTakeFirstOrThrow();
        viewCounts = { open: Number(count.open), processed: Number(count.processed), total: Number(count.total) };
    }
    const total = view === 'OPEN' ? viewCounts.open
        : view === 'PROCESSED' ? viewCounts.processed : viewCounts.total;
    if (params.reason !== undefined && effectiveTaskIds?.length === 0)
        return { items: [], total: 0, viewCounts };
    let rowsQuery = makeFilteredQuery(params, coordinatorAreaIds, effectiveTaskIds);
    if (view === 'OPEN')
        rowsQuery = rowsQuery.where('task.status', 'not in', [...PROCESSED_TASK_STATUSES]);
    if (view === 'PROCESSED')
        rowsQuery = rowsQuery.where('task.status', 'in', [...PROCESSED_TASK_STATUSES]);
    rowsQuery = applyOrdering(rowsQuery, params, view);
    const rows = await rowsQuery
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
        'health.actual_percent as healthActualPercent',
        'health.planned_percent as healthPlannedPercent',
        'health.progress_label as progressLabel',
        'health.late_start as lateStart',
        'health.is_stale as isStale',
        'health.rework_count as reworkCount',
        'health.behind_since as behindSince',
    ])
        .limit(params.pageSize)
        .offset((params.page - 1) * params.pageSize)
        .execute();
    if (rows.length === 0)
        return { items: [], total, viewCounts };
    const taskIds = rows.map((row) => String(row.id));
    healthByTaskId ??= await loadTaskHealthForTracking(params.projectId, taskIds);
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
            health: {
                actualPercent: row.healthActualPercent === null ? null : Number(row.healthActualPercent),
                plannedPercent: row.healthPlannedPercent === null ? null : Number(row.healthPlannedPercent),
                progressLabel: row.progressLabel,
                lateStart: row.lateStart,
                isStale: row.isStale,
                reworkCount: Number(row.reworkCount),
                behindSince: row.behindSince === null ? null : formatDate(row.behindSince),
            },
            actualPercent: healthByTaskId?.get(taskId)?.actualPercent ?? null,
            plannedPercent: healthByTaskId?.get(taskId)?.plannedPercent ?? null,
            progressLabel: healthByTaskId?.get(taskId)?.progressLabel,
            lateStart: healthByTaskId?.get(taskId)?.lateStart,
            isStale: healthByTaskId?.get(taskId)?.isStale,
            reason: healthByTaskId?.get(taskId)?.reason ?? null,
            otherReasons: healthByTaskId?.get(taskId)?.otherReasons ?? [],
            firstDefect: status === 'REWORK_REQUIRED' ? defectByTask.get(taskId) ?? null : null,
            suspendReason: status === 'SUSPENDED' ? suspendReasonByTask.get(taskId) ?? null : null,
            cardNote: CREW_CARD_NOTE[status] ?? null,
        };
    });
    return { items, total, viewCounts };
};
function applyOrdering(query, params, view) {
    const isProcessed = sql `${sql.ref('task.status')} in (${sql.join(PROCESSED_TASK_STATUSES.map((status) => sql.val(status)))})`;
    const completedAt = sql `coalesce((
    select max(history.changed_at)
    from vinacon.task_status_history history
    where history.task_id = ${sql.ref('task.id')}
      and history.to_status = ${sql.ref('task.status')}
  ), ${sql.ref('task.updated_at')})`;
    if (view === 'PROCESSED') {
        if (params.sortBy)
            query = applyCustomSort(query, params.sortBy, params.sortDirection);
        else
            query = query.orderBy(completedAt, 'desc');
        return query.orderBy('task.code', 'asc').orderBy('task.id', 'asc');
    }
    if (view === 'ALL') {
        query = query.orderBy(isProcessed, 'asc');
        query = query.orderBy(sql `case when ${isProcessed} then ${completedAt} end`, 'desc');
        if (params.sortBy)
            query = applyCustomSort(query, params.sortBy, params.sortDirection);
        else {
            query = query.orderBy(progressPriority(true), 'asc')
                .orderBy(sql `case when not ${isProcessed} then ${sql.ref('tracking.effective_due_date')} end`, 'asc')
                .orderBy(sql `case when not ${isProcessed} then ${sql.ref('task.code')} end`, 'asc');
        }
        return query.orderBy('task.code', 'asc').orderBy('task.id', 'asc');
    }
    if (params.sortBy)
        query = applyCustomSort(query, params.sortBy, params.sortDirection);
    else
        query = query.orderBy(progressPriority(false), 'asc').orderBy('tracking.effective_due_date', 'asc');
    return query.orderBy('task.code', 'asc').orderBy('task.id', 'asc');
}
function progressPriority(processedLast) {
    const openRank = sql `case ${sql.ref('health.progress_label')}
    when 'OVERDUE' then 0
    when 'BEHIND' then 1
    when 'DUE_SOON' then 2
    else 3 end`;
    if (!processedLast)
        return openRank;
    const isProcessed = sql `${sql.ref('task.status')} in (${sql.join(PROCESSED_TASK_STATUSES.map((status) => sql.val(status)))})`;
    return sql `case when ${isProcessed} then 4 else ${openRank} end`;
}
function applyCustomSort(query, sortBy, direction) {
    const order = direction;
    switch (sortBy) {
        case 'CODE': return query.orderBy('task.code', order);
        case 'NAME': return query.orderBy('task.name', order);
        case 'AREA': return query.orderBy('area.code', order).orderBy('area.name', order);
        case 'CREW': return query.orderBy('crew.name', order);
        case 'STATUS': return query.orderBy(taskStatusRank(), order);
        case 'START_DATE': return query.orderBy('task.planned_start_date', order);
        case 'DUE_DATE': return query.orderBy('tracking.effective_due_date', order);
        case undefined: return query;
    }
}
function taskStatusRank() {
    const ranks = TASK_STATUS_LIFECYCLE_ORDER.map((status, index) => sql `when ${status} then ${sql.lit(index)}`);
    return sql `case ${sql.ref('task.status')} ${sql.join(ranks, sql ` `)} end`;
}
function makeFilteredQuery(params, coordinatorAreaIds, taskIds) {
    let query = db
        .selectFrom('v_task_tracking as tracking')
        .innerJoin('task as task', 'task.id', 'tracking.task_id')
        .innerJoin(sql `v_task_health`.as('health'), 'health.task_id', 'task.id')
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
    if (params.warning === 'BEHIND')
        query = query.where('health.progress_label', '=', 'BEHIND');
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
