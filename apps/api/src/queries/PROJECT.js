import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
import { sql } from 'kysely';
export const PROJECT = async (ctx, params) => {
    const project = await db.selectFrom('project').selectAll().where('id', '=', String(params.projectId)).executeTakeFirst();
    if (!project)
        throw new ApiError('NOT_FOUND', 'Không tìm thấy dự án');
    const thresholds = await db.selectFrom('project_threshold').selectAll().where('project_id', '=', project.id).executeTakeFirst();
    if (!thresholds)
        throw new ApiError('NOT_FOUND', 'Không tìm thấy ngưỡng của dự án');
    const staleSettings = await sql `
    SELECT stale_progress_days AS "staleProgressDays"
      FROM project_threshold WHERE project_id = ${String(project.id)}
  `.execute(db);
    const staleProgressDays = staleSettings.rows[0]?.staleProgressDays;
    if (staleProgressDays === undefined)
        throw new ApiError('NOT_FOUND', 'Không tìm thấy ngưỡng cập nhật tiến độ của dự án');
    const managers = await db
        .selectFrom('project_member as member')
        .innerJoin('account as account', 'account.id', 'member.account_id')
        .select([
        'member.id as memberId',
        'member.account_id as accountId',
        'account.full_name as fullName',
        'member.valid_from as validFrom',
    ])
        .where('member.project_id', '=', project.id)
        .where('member.role', '=', 'PROJECT_MANAGER')
        .where('member.valid_to', 'is', null)
        .orderBy('member.valid_from')
        .orderBy('member.id')
        .execute();
    const projectRole = ctx.projects.get(params.projectId)?.roles.has('PROJECT_MANAGER');
    const allowedProjectActions = ctx.channel !== 'WEB' || !projectRole
        ? []
        : project.status === 'PREPARING'
            ? ['PROJECT_UPDATE', 'PROJECT_ACTIVATE']
            : project.status === 'ACTIVE'
                ? ['PROJECT_UPDATE', 'PROJECT_SUSPEND', 'PROJECT_CLOSE']
                : project.status === 'SUSPENDED'
                    ? ['PROJECT_UPDATE', 'PROJECT_RESUME', 'PROJECT_CLOSE']
                    : ['PROJECT_REOPEN'];
    return {
        project: {
            id: Number(project.id),
            code: project.code,
            name: project.name,
            status: project.status,
            location: project.location,
            investor: project.investor,
            plannedStartDate: formatDate(project.planned_start_date),
            plannedEndDate: formatDate(project.planned_end_date),
            description: project.description,
            managerName: managers.map((manager) => manager.fullName).join(', ') || null,
            managers: managers.map((manager) => ({
                memberId: Number(manager.memberId),
                accountId: Number(manager.accountId),
                fullName: manager.fullName,
            })),
            createdBy: Number(project.created_by),
            createdAt: project.created_at.toISOString(),
        },
        thresholds: {
            acceptanceWaitHours: thresholds.acceptance_wait_hours,
            dueSoonDays: thresholds.due_soon_days,
            issueResolveHours: thresholds.issue_resolve_hours,
            reviewWaitHours: thresholds.review_wait_hours,
            inspectionWaitHours: thresholds.inspection_wait_hours,
            consecutiveFailLimit: thresholds.consecutive_fail_limit,
            staleProgressDays,
            updatedAt: thresholds.updated_at.toISOString(),
        },
        allowedProjectActions,
    };
};
function formatDate(value) {
    if (value === null)
        return null;
    return value instanceof Date ? value.toISOString().slice(0, 10) : value.slice(0, 10);
}
