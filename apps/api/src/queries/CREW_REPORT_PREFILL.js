import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
export const CREW_REPORT_PREFILL = async (_ctx, params) => {
    const task = await db.selectFrom('task as task')
        .innerJoin('work_type as workType', 'workType.id', 'task.work_type_id')
        .innerJoin('area as area', 'area.id', 'task.area_id')
        .leftJoin('crew_assignment as assignment', (join) => join
        .onRef('assignment.task_id', '=', 'task.id')
        .on('assignment.revoked_at', 'is', null))
        .leftJoin('crew as crew', 'crew.id', 'assignment.crew_id')
        .select([
        'task.id as id',
        'task.project_id as projectId',
        'task.work_type_id as workTypeId',
        'task.area_id as areaId',
        'task.planned_quantity as plannedQuantity',
        'task.cumulative_quantity as cumulativeQuantity',
        'task.unit as unit',
        'workType.name as workTypeName',
        'area.name as areaName',
        'crew.name as crewName',
    ])
        .where('task.id', '=', String(params.taskId))
        .executeTakeFirst();
    if (!task)
        throw new ApiError('NOT_FOUND', 'Không tìm thấy Công việc.');
    const histories = await db.selectFrom('task_status_history')
        .select(['action', 'to_status as toStatus', 'device_time as deviceTime', 'changed_at as changedAt'])
        .where('task_id', '=', String(params.taskId))
        .orderBy('id')
        .execute();
    const start = histories.find((row) => row.action === 'START' && row.toStatus === 'IN_PROGRESS');
    const done = lastWhere(histories, (row) => row.toStatus === 'CONSTRUCTION_DONE');
    const passed = lastWhere(histories, (row) => row.toStatus === 'PASSED');
    const quantity = task.plannedQuantity === null || task.unit === null
        ? ''
        : `; khối lượng ${formatQuantity(task.cumulativeQuantity)}/${formatQuantity(task.plannedQuantity)} ${task.unit}`;
    const summary = `${task.workTypeName} ${task.areaName} – ${task.crewName ?? '—'}; bắt đầu ${formatDdMm(start?.deviceTime ?? start?.changedAt ?? null)}, Thi công xong ${formatDdMm(done?.deviceTime ?? done?.changedAt ?? null)}, Đạt ${formatDdMm(passed?.deviceTime ?? passed?.changedAt ?? null)}${quantity}`;
    const reports = await db.selectFrom('crew_report as report')
        .innerJoin('account as submitter', 'submitter.id', 'report.submitted_by')
        .leftJoin('account as reviewer', 'reviewer.id', 'report.reviewed_by')
        .select([
        'report.id as id',
        'report.submission_no as submissionNo',
        'report.summary as summary',
        'report.has_backlog as hasBacklog',
        'report.backlog_note as backlogNote',
        'report.submitted_at as submittedAt',
        'report.is_proxy as isProxy',
        'report.proxy_reason as proxyReason',
        'report.revision_reason as revisionReason',
        'report.reviewed_at as reviewedAt',
        'submitter.full_name as submittedByName',
        'reviewer.full_name as reviewedByName',
    ])
        .where('report.task_id', '=', String(params.taskId))
        .orderBy('report.submission_no')
        .execute();
    const previousSubmissions = reports.map((report) => ({
        id: Number(report.id),
        submissionNo: Number(report.submissionNo),
        summary: report.summary,
        hasBacklog: report.hasBacklog,
        backlogNote: report.backlogNote,
        submittedByName: report.submittedByName,
        submittedAt: toIso(report.submittedAt),
        isProxy: report.isProxy,
        proxyReason: report.proxyReason,
        revisionReason: report.revisionReason,
        reviewedByName: report.reviewedByName,
        reviewedAt: report.reviewedAt === null ? null : toIso(report.reviewedAt),
    }));
    const latestSubmission = previousSubmissions.at(-1);
    return {
        summary,
        previousSubmissions,
        lastRevisionReason: latestSubmission?.revisionReason ?? null,
    };
};
function lastWhere(rows, predicate) {
    for (let index = rows.length - 1; index >= 0; index -= 1) {
        const row = rows[index];
        if (row !== undefined && predicate(row))
            return row;
    }
    return undefined;
}
function formatDdMm(value) {
    if (value === null)
        return '—';
    return new Intl.DateTimeFormat('en-GB', {
        day: '2-digit',
        month: '2-digit',
        timeZone: 'Asia/Ho_Chi_Minh',
    }).format(new Date(value));
}
function formatQuantity(value) {
    return new Intl.NumberFormat('vi-VN', { useGrouping: false, maximumFractionDigits: 3 }).format(Number(value));
}
function toIso(value) {
    return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}
