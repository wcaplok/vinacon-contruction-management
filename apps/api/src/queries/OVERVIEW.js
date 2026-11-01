import { CONCLUSIONS, CONCLUSION_LABEL, ISSUE_LEVELS, ISSUE_STATUS_LABEL, ISSUE_STATUSES, TASK_STATUSES, TASK_STATUS_LABEL, } from '@vinacon/shared';
import { sql } from 'kysely';
import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
export const OVERVIEW = async (ctx, params) => {
    const project = await db.selectFrom('project')
        .select('id')
        .where('id', '=', String(params.projectId))
        .executeTakeFirst();
    if (!project)
        throw new ApiError('NOT_FOUND', 'Không tìm thấy dự án');
    const coordinatorScoped = ctx.actingRole === 'COORDINATOR' && params.myAreasOnly !== false;
    const coordinatorAreaIds = coordinatorScoped
        ? [...(ctx.projects.get(params.projectId)?.areaIds ?? [])]
        : null;
    const baseTaskFilter = {
        projectId: params.projectId,
        ...(params.sectionId === undefined ? {} : { sectionId: params.sectionId }),
        ...(params.areaId === undefined ? {} : { areaId: params.areaId }),
        ...(ctx.actingRole === 'COORDINATOR' ? { myAreasOnly: coordinatorScoped } : {}),
    };
    const now = new Date().toISOString();
    const week = getVietnameseWeek();
    if (coordinatorAreaIds?.length === 0) {
        return emptyOverview(baseTaskFilter, now, week);
    }
    const cancelledStatus = taskStatusForLabel('Đã hủy');
    const completedStatus = taskStatusForLabel('Hoàn tất');
    const closedIssueStatus = issueStatusForLabel('Đã đóng');
    const resolvedIssueStatus = issueStatusForLabel('Đã xử lý');
    const activeIssueStatuses = ISSUE_STATUSES.filter((status) => status !== closedIssueStatus && status !== resolvedIssueStatus);
    const openIssueStatuses = ISSUE_STATUSES.filter((status) => status !== closedIssueStatus);
    const passedConclusion = CONCLUSIONS.find((conclusion) => CONCLUSION_LABEL[conclusion] === 'Đạt');
    if (!passedConclusion)
        throw new Error('Thiếu nhãn kết luận Đạt');
    const [taskStatusRows, areaRows, overdueTaskRows, issueRows, areaIssueRows, overdueIssueRows, queue, firstPass] = await Promise.all([
        makeTaskStatusQuery(params, coordinatorAreaIds).execute(),
        makeAreaQuery(params, coordinatorAreaIds, cancelledStatus, completedStatus).execute(),
        makeOverdueTaskQuery(params, coordinatorAreaIds).execute(),
        makeIssueLevelQuery(params, coordinatorAreaIds, openIssueStatuses, activeIssueStatuses, resolvedIssueStatus).execute(),
        makeAreaIssueQuery(params, coordinatorAreaIds, closedIssueStatus).execute(),
        makeOverdueIssueQuery(params, coordinatorAreaIds, activeIssueStatuses, resolvedIssueStatus).execute(),
        makeQueueQuery(params, coordinatorAreaIds).executeTakeFirstOrThrow(),
        makeFirstPassQuery(params, coordinatorAreaIds, passedConclusion).executeTakeFirstOrThrow(),
    ]);
    const tasksByStatus = Object.fromEntries(TASK_STATUSES.map((status) => [status, 0]));
    for (const row of taskStatusRows) {
        if (TASK_STATUSES.includes(row.status))
            tasksByStatus[row.status] = Number(row.count);
    }
    const openIssuesByLevel = Object.fromEntries(ISSUE_LEVELS.map((level) => [level, 0]));
    const overdueIssuesByLevel = Object.fromEntries(ISSUE_LEVELS.map((level) => [level, 0]));
    const openIssueIdsByLevel = Object.fromEntries(ISSUE_LEVELS.map((level) => [level, []]));
    const openIssueTaskIdsByLevel = Object.fromEntries(ISSUE_LEVELS.map((level) => [level, []]));
    const overdueIssueIdsByLevel = Object.fromEntries(ISSUE_LEVELS.map((level) => [level, []]));
    const overdueIssueTaskIdsByLevel = Object.fromEntries(ISSUE_LEVELS.map((level) => [level, []]));
    for (const row of issueRows) {
        if (!ISSUE_LEVELS.includes(row.level))
            continue;
        const level = row.level;
        openIssuesByLevel[level] = Number(row.openCount);
        overdueIssuesByLevel[level] = Number(row.overdueCount);
        openIssueIdsByLevel[level] = toNumbers(row.issueIds);
        openIssueTaskIdsByLevel[level] = toNumbers(row.taskIds);
        overdueIssueIdsByLevel[level] = toNumbers(row.overdueIssueIds);
        overdueIssueTaskIdsByLevel[level] = toNumbers(row.overdueTaskIds);
    }
    const openIssueIdsByArea = new Map();
    const openIssueTaskIdsByArea = new Map();
    for (const row of areaIssueRows) {
        openIssueIdsByArea.set(Number(row.areaId), toNumbers(row.issueIds));
        openIssueTaskIdsByArea.set(Number(row.areaId), toNumbers(row.taskIds));
    }
    const completionByArea = areaRows.map((row) => {
        const areaId = Number(row.areaId);
        const sectionId = Number(row.sectionId);
        const completedCount = Number(row.completedCount);
        const totalActiveCount = Number(row.totalActiveCount);
        const cancelledCount = Number(row.cancelledCount);
        const activeTaskIds = toNumbers(row.activeTaskIds);
        const completedTaskIds = toNumbers(row.completedTaskIds);
        const openIssueIds = openIssueIdsByArea.get(areaId) ?? [];
        return {
            areaId,
            sectionId,
            areaCode: row.areaCode,
            areaName: row.areaName,
            sectionCode: row.sectionCode,
            sectionName: row.sectionName,
            completedCount,
            totalActiveCount,
            cancelledCount,
            completionRate: totalActiveCount > 0 ? Number(((100 * completedCount) / totalActiveCount).toFixed(1)) : null,
            openIssueCount: openIssueIds.length,
            activeTaskIds,
            completedTaskIds,
            openIssueIds,
            openIssueTaskIds: openIssueTaskIdsByArea.get(areaId) ?? [],
            filter: {
                activeTasks: { ...baseTaskFilter, ids: activeTaskIds.join(',') },
                completedTasks: { ...baseTaskFilter, sectionId, areaId, status: completedStatus, ids: completedTaskIds.join(',') },
                openIssues: { projectId: params.projectId, ids: openIssueIds.join(',') },
            },
        };
    });
    const overdueTaskIds = toNumbersFromSingleRows(overdueTaskRows, 'taskId');
    const overdueIssueIds = overdueIssueRows.map((row) => Number(row.issueId));
    const overdueIssueTaskIds = overdueIssueRows.map((row) => Number(row.taskId));
    const queueRequestIds = toNumbers(queue.requestIds);
    const queueTaskIds = toNumbers(queue.taskIds);
    const firstPassTaskIds = toNumbers(firstPass.taskIds);
    const totalCount = Number(firstPass.totalCount);
    const passedCount = Number(firstPass.passedCount);
    const rate = totalCount > 0 ? Number(((100 * passedCount) / totalCount).toFixed(1)) : null;
    const overdueIssues = overdueIssueIds.length;
    const filters = createFilters(baseTaskFilter, openIssueIdsByLevel, overdueIssueIds, queueRequestIds, queueTaskIds, firstPassTaskIds);
    return {
        generatedAt: now,
        tasksByStatus,
        totalTaskCount: Object.values(tasksByStatus).reduce((sum, count) => sum + count, 0),
        cancelledTaskCount: tasksByStatus[cancelledStatus],
        completionByArea,
        overdueCount: overdueTaskIds.length,
        overdueTaskIds,
        openIssuesByLevel,
        openIssueIdsByLevel,
        openIssueTaskIdsByLevel,
        overdueIssuesByLevel,
        overdueIssueIdsByLevel,
        overdueIssueTaskIdsByLevel,
        overdueIssues,
        overdueIssueIds,
        overdueIssueTaskIds,
        queueCount: Number(queue.count),
        longestWaitHours: queue.longestWaitHours === null ? null : Number(queue.longestWaitHours),
        queueRequestIds,
        queueTaskIds,
        firstPassRateThisWeek: {
            rate,
            passedCount,
            totalCount,
            taskIds: firstPassTaskIds,
            weekStart: week.start,
            weekEnd: week.end,
        },
        filters,
    };
    function makeTaskStatusQuery(queryParams, areaIds) {
        let query = db.selectFrom('task')
            .innerJoin('area as area', 'area.id', 'task.area_id')
            .select(['task.status as status', (eb) => eb.fn.countAll().as('count')])
            .where('task.project_id', '=', String(queryParams.projectId));
        if (queryParams.sectionId !== undefined)
            query = query.where('area.section_id', '=', String(queryParams.sectionId));
        if (queryParams.areaId !== undefined)
            query = query.where('task.area_id', '=', String(queryParams.areaId));
        if (areaIds !== null)
            query = query.where('task.area_id', 'in', areaIds.map(String));
        return query.groupBy('task.status');
    }
};
function makeAreaQuery(params, areaIds, cancelledStatus, completedStatus) {
    let query = db.selectFrom('area as area')
        .innerJoin('project_section as section', 'section.id', 'area.section_id')
        .leftJoin('task as task', 'task.area_id', 'area.id')
        .select([
        'area.id as areaId',
        'area.section_id as sectionId',
        'area.code as areaCode',
        'area.name as areaName',
        'section.code as sectionCode',
        'section.name as sectionName',
        sql `count(task.id) filter (where ${sql.ref('task.status')} = ${sql.val(completedStatus)})`.as('completedCount'),
        sql `count(task.id) filter (where ${sql.ref('task.status')} <> ${sql.val(cancelledStatus)})`.as('totalActiveCount'),
        sql `count(task.id) filter (where ${sql.ref('task.status')} = ${sql.val(cancelledStatus)})`.as('cancelledCount'),
        sql `coalesce(array_agg(${sql.ref('task.id')} order by ${sql.ref('task.id')}) filter (where ${sql.ref('task.id')} is not null and ${sql.ref('task.status')} <> ${sql.val(cancelledStatus)}), '{}'::bigint[])`.as('activeTaskIds'),
        sql `coalesce(array_agg(${sql.ref('task.id')} order by ${sql.ref('task.id')}) filter (where ${sql.ref('task.status')} = ${sql.val(completedStatus)}), '{}'::bigint[])`.as('completedTaskIds'),
    ])
        .where('area.project_id', '=', String(params.projectId));
    if (params.sectionId !== undefined)
        query = query.where('area.section_id', '=', String(params.sectionId));
    if (params.areaId !== undefined)
        query = query.where('area.id', '=', String(params.areaId));
    if (areaIds !== null)
        query = query.where('area.id', 'in', areaIds.map(String));
    return query.groupBy(['area.id', 'area.section_id', 'area.code', 'area.name', 'section.code', 'section.name']).orderBy('area.id');
}
function makeOverdueTaskQuery(params, areaIds) {
    let query = db.selectFrom('v_task_tracking as tracking')
        .innerJoin('task as task', 'task.id', 'tracking.task_id')
        .innerJoin('area as area', 'area.id', 'task.area_id')
        .select('task.id as taskId')
        .where('tracking.project_id', '=', String(params.projectId))
        .where('tracking.is_overdue', '=', true);
    if (params.sectionId !== undefined)
        query = query.where('area.section_id', '=', String(params.sectionId));
    if (params.areaId !== undefined)
        query = query.where('task.area_id', '=', String(params.areaId));
    if (areaIds !== null)
        query = query.where('task.area_id', 'in', areaIds.map(String));
    return query.orderBy('task.id');
}
function makeIssueLevelQuery(params, areaIds, openStatuses, handlerStatuses, resolvedStatus) {
    const overduePredicate = issueOverduePredicate(handlerStatuses, resolvedStatus);
    let query = db.selectFrom('issue as issue')
        .innerJoin('task as task', 'task.id', 'issue.task_id')
        .innerJoin('area as area', 'area.id', 'task.area_id')
        .innerJoin('project_threshold as threshold', 'threshold.project_id', 'task.project_id')
        .select([
        'issue.level as level',
        (eb) => eb.fn.countAll().as('openCount'),
        sql `count(*) filter (where ${overduePredicate})`.as('overdueCount'),
        sql `coalesce(array_agg(${sql.ref('issue.id')} order by ${sql.ref('issue.id')}), '{}'::bigint[])`.as('issueIds'),
        sql `coalesce(array_agg(${sql.ref('issue.task_id')} order by ${sql.ref('issue.task_id')}), '{}'::bigint[])`.as('taskIds'),
        sql `coalesce(array_agg(${sql.ref('issue.id')} order by ${sql.ref('issue.id')}) filter (where ${overduePredicate}), '{}'::bigint[])`.as('overdueIssueIds'),
        sql `coalesce(array_agg(${sql.ref('issue.task_id')} order by ${sql.ref('issue.task_id')}) filter (where ${overduePredicate}), '{}'::bigint[])`.as('overdueTaskIds'),
    ])
        .where('task.project_id', '=', String(params.projectId))
        .where('issue.status', 'in', openStatuses);
    if (params.sectionId !== undefined)
        query = query.where('area.section_id', '=', String(params.sectionId));
    if (params.areaId !== undefined)
        query = query.where('task.area_id', '=', String(params.areaId));
    if (areaIds !== null)
        query = query.where('task.area_id', 'in', areaIds.map(String));
    return query.groupBy('issue.level');
}
function makeAreaIssueQuery(params, areaIds, closedStatus) {
    let query = db.selectFrom('issue as issue')
        .innerJoin('task as task', 'task.id', 'issue.task_id')
        .innerJoin('area as area', 'area.id', 'task.area_id')
        .select([
        'task.area_id as areaId',
        sql `coalesce(array_agg(${sql.ref('issue.id')} order by ${sql.ref('issue.id')}), '{}'::bigint[])`.as('issueIds'),
        sql `coalesce(array_agg(${sql.ref('issue.task_id')} order by ${sql.ref('issue.task_id')}), '{}'::bigint[])`.as('taskIds'),
    ])
        .where('task.project_id', '=', String(params.projectId))
        .where('issue.status', '<>', closedStatus);
    if (params.sectionId !== undefined)
        query = query.where('area.section_id', '=', String(params.sectionId));
    if (params.areaId !== undefined)
        query = query.where('task.area_id', '=', String(params.areaId));
    if (areaIds !== null)
        query = query.where('task.area_id', 'in', areaIds.map(String));
    return query.groupBy('task.area_id');
}
function makeOverdueIssueQuery(params, areaIds, handlerStatuses, resolvedStatus) {
    let query = db.selectFrom('issue as issue')
        .innerJoin('task as task', 'task.id', 'issue.task_id')
        .innerJoin('area as area', 'area.id', 'task.area_id')
        .innerJoin('project_threshold as threshold', 'threshold.project_id', 'task.project_id')
        .select(['issue.id as issueId', 'issue.task_id as taskId'])
        .where('task.project_id', '=', String(params.projectId))
        .where(issueOverduePredicate(handlerStatuses, resolvedStatus));
    if (params.sectionId !== undefined)
        query = query.where('area.section_id', '=', String(params.sectionId));
    if (params.areaId !== undefined)
        query = query.where('task.area_id', '=', String(params.areaId));
    if (areaIds !== null)
        query = query.where('task.area_id', 'in', areaIds.map(String));
    return query.orderBy('issue.id');
}
function makeQueueQuery(params, areaIds) {
    let query = db.selectFrom('v_inspection_queue as queue')
        .innerJoin('task as task', 'task.id', 'queue.task_id')
        .innerJoin('area as area', 'area.id', 'task.area_id')
        .select([
        (eb) => eb.fn.countAll().as('count'),
        sql `max(${sql.ref('queue.waiting_hours')})`.as('longestWaitHours'),
        sql `coalesce(array_agg(distinct ${sql.ref('queue.request_id')} order by ${sql.ref('queue.request_id')}), '{}'::bigint[])`.as('requestIds'),
        sql `coalesce(array_agg(distinct ${sql.ref('task.id')} order by ${sql.ref('task.id')}), '{}'::bigint[])`.as('taskIds'),
    ])
        .where('queue.project_id', '=', String(params.projectId));
    if (params.sectionId !== undefined)
        query = query.where('area.section_id', '=', String(params.sectionId));
    if (params.areaId !== undefined)
        query = query.where('task.area_id', '=', String(params.areaId));
    if (areaIds !== null)
        query = query.where('task.area_id', 'in', areaIds.map(String));
    return query;
}
function makeFirstPassQuery(params, areaIds, passedConclusion) {
    let query = db.selectFrom('v_first_inspection as first')
        .innerJoin('task as task', 'task.id', 'first.task_id')
        .innerJoin('area as area', 'area.id', 'task.area_id')
        .select([
        (eb) => eb.fn.countAll().as('totalCount'),
        sql `count(*) filter (where ${sql.ref('first.conclusion')} = ${sql.val(passedConclusion)})`.as('passedCount'),
        sql `coalesce(array_agg(distinct ${sql.ref('task.id')} order by ${sql.ref('task.id')}), '{}'::bigint[])`.as('taskIds'),
    ])
        .where('first.project_id', '=', String(params.projectId))
        .where(sql `
      (${sql.ref('first.recorded_at')} at time zone 'Asia/Ho_Chi_Minh')::date >= date_trunc('week', vn_today()::timestamp)::date
      and (${sql.ref('first.recorded_at')} at time zone 'Asia/Ho_Chi_Minh')::date < (date_trunc('week', vn_today()::timestamp) + interval '7 days')::date
    `);
    if (params.sectionId !== undefined)
        query = query.where('area.section_id', '=', String(params.sectionId));
    if (params.areaId !== undefined)
        query = query.where('task.area_id', '=', String(params.areaId));
    if (areaIds !== null)
        query = query.where('task.area_id', 'in', areaIds.map(String));
    return query;
}
function issueOverduePredicate(handlerStatuses, resolvedStatus) {
    return sql `(
    (${sql.ref('issue.status')} in (${sql.join(handlerStatuses.map((status) => sql.val(status)))})
      and ${sql.ref('issue.handler_since')} < now() - make_interval(hours => ${sql.ref('threshold.issue_resolve_hours')})
    ) or (
      ${sql.ref('issue.status')} = ${sql.val(resolvedStatus)}
      and ${sql.ref('issue.resolved_at')} < now() - make_interval(hours => ${sql.ref('threshold.issue_resolve_hours')})
    )
  )`;
}
function createFilters(base, issueIdsByLevel, overdueIssueIds, queueRequestIds, queueTaskIds, firstPassTaskIds) {
    return {
        tasksByStatus: Object.fromEntries(TASK_STATUSES.map((status) => [status, { ...base, status }])),
        overdueTasks: { ...base, warning: 'OVERDUE' },
        openIssuesByLevel: Object.fromEntries(ISSUE_LEVELS.map((level) => [level, {
                projectId: base.projectId,
                level,
                ids: issueIdsByLevel[level].join(','),
            }])),
        overdueIssues: { projectId: base.projectId, ids: overdueIssueIds.join(',') },
        inspectionQueue: {
            projectId: base.projectId,
            ...(base.areaId === undefined ? {} : { areaId: base.areaId }),
            requestIds: queueRequestIds.join(','),
        },
        inspectionQueueTasks: { ...base, ids: queueTaskIds.join(',') },
        firstPassThisWeek: { ...base, ids: firstPassTaskIds.join(',') },
    };
}
function emptyOverview(base, generatedAt, week) {
    const tasksByStatus = Object.fromEntries(TASK_STATUSES.map((status) => [status, 0]));
    const openIssuesByLevel = Object.fromEntries(ISSUE_LEVELS.map((level) => [level, 0]));
    const issueIdsByLevel = Object.fromEntries(ISSUE_LEVELS.map((level) => [level, []]));
    return {
        generatedAt,
        tasksByStatus,
        totalTaskCount: 0,
        cancelledTaskCount: 0,
        completionByArea: [],
        overdueCount: 0,
        overdueTaskIds: [],
        openIssuesByLevel,
        openIssueIdsByLevel: issueIdsByLevel,
        openIssueTaskIdsByLevel: issueIdsByLevel,
        overdueIssuesByLevel: openIssuesByLevel,
        overdueIssueIdsByLevel: issueIdsByLevel,
        overdueIssueTaskIdsByLevel: issueIdsByLevel,
        overdueIssues: 0,
        overdueIssueIds: [],
        overdueIssueTaskIds: [],
        queueCount: 0,
        longestWaitHours: null,
        queueRequestIds: [],
        queueTaskIds: [],
        firstPassRateThisWeek: { rate: null, passedCount: 0, totalCount: 0, taskIds: [], weekStart: week.start, weekEnd: week.end },
        filters: createFilters(base, issueIdsByLevel, [], [], [], []),
    };
}
function taskStatusForLabel(label) {
    const status = TASK_STATUSES.find((candidate) => TASK_STATUS_LABEL[candidate] === label);
    if (!status)
        throw new Error(`Thiếu trạng thái Công việc: ${label}`);
    return status;
}
function issueStatusForLabel(label) {
    const status = ISSUE_STATUSES.find((candidate) => ISSUE_STATUS_LABEL[candidate] === label);
    if (!status)
        throw new Error(`Thiếu trạng thái vướng mắc: ${label}`);
    return status;
}
function toNumbers(values) {
    return values?.map(Number) ?? [];
}
function toNumbersFromSingleRows(rows, key) {
    return rows.map((row) => Number(row[key])).filter(Number.isFinite);
}
function getVietnameseWeek() {
    const localDate = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Ho_Chi_Minh',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(new Date());
    const [year, month, day] = localDate.split('-').map(Number);
    const start = new Date(Date.UTC(year, month - 1, day));
    start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
    const end = new Date(start);
    end.setUTCDate(end.getUTCDate() + 6);
    return { start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) };
}
