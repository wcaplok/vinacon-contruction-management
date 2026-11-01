import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
export const CREW_LOAD = async (_ctx, params) => {
    if (params.from > params.to) {
        throw new ApiError('VALIDATION', 'Ngày bắt đầu xem tải không được sau ngày kết thúc');
    }
    let targetTradeId = null;
    if (params.workTypeId !== undefined) {
        const workType = await db
            .selectFrom('work_type')
            .select('trade_id as tradeId')
            .where('id', '=', String(params.workTypeId))
            .where('project_id', '=', String(params.projectId))
            .executeTakeFirst();
        if (!workType)
            throw new ApiError('NOT_FOUND', 'Không tìm thấy Loại công việc trong dự án');
        targetTradeId = Number(workType.tradeId);
    }
    const crews = await db
        .selectFrom('project_crew as projectCrew')
        .innerJoin('crew as crew', 'crew.id', 'projectCrew.crew_id')
        .innerJoin('trade as trade', 'trade.id', 'crew.trade_id')
        .leftJoin('crew_member as leader', (join) => join
        .onRef('leader.crew_id', '=', 'crew.id')
        .on('leader.role', '=', 'LEADER')
        .on('leader.valid_to', 'is', null))
        .leftJoin('account as leaderAccount', (join) => join
        .onRef('leaderAccount.id', '=', 'leader.account_id')
        .on('leaderAccount.status', '=', 'ACTIVE'))
        .select([
        'crew.id as crewId',
        'crew.code as code',
        'crew.name as name',
        'crew.trade_id as tradeId',
        'trade.name as tradeName',
        'crew.status as status',
        'leaderAccount.full_name as leaderName',
    ])
        .where('projectCrew.project_id', '=', String(params.projectId))
        .where('projectCrew.left_on', 'is', null)
        .where('crew.status', '=', 'ACTIVE')
        .orderBy('crew.code')
        .execute();
    if (crews.length === 0)
        return [];
    const assignments = await db
        .selectFrom('crew_assignment as assignment')
        .innerJoin('task as task', 'task.id', 'assignment.task_id')
        .select([
        'assignment.crew_id as crewId',
        'task.id as id',
        'task.code as code',
        'task.name as name',
        'task.status as status',
        'task.planned_start_date as plannedStartDate',
        'task.effective_due_date as effectiveDueDate',
        'task.due_date as dueDate',
    ])
        .where('assignment.crew_id', 'in', crews.map((crew) => String(crew.crewId)))
        .where('assignment.revoked_at', 'is', null)
        .where('task.project_id', '=', String(params.projectId))
        .where('task.status', 'not in', ['COMPLETED', 'CANCELLED'])
        .where('task.planned_start_date', '<=', new Date(`${params.to}T23:59:59.999Z`))
        .where('task.effective_due_date', '>=', new Date(`${params.from}T00:00:00.000Z`))
        .orderBy('task.planned_start_date')
        .orderBy('task.code')
        .execute();
    const tasksByCrew = new Map();
    for (const assignment of assignments) {
        const crewId = Number(assignment.crewId);
        const current = tasksByCrew.get(crewId) ?? [];
        current.push(assignment);
        tasksByCrew.set(crewId, current);
    }
    return crews
        .map((crew) => ({
        crewId: Number(crew.crewId),
        code: crew.code,
        name: crew.name,
        tradeId: Number(crew.tradeId),
        tradeName: crew.tradeName,
        leaderName: crew.leaderName ?? null,
        status: crew.status,
        tradeMatches: targetTradeId !== null && Number(crew.tradeId) === targetTradeId,
        openTasks: (tasksByCrew.get(Number(crew.crewId)) ?? []).map((task) => ({
            id: Number(task.id),
            code: task.code,
            name: task.name,
            status: task.status,
            plannedStartDate: formatDate(task.plannedStartDate),
            effectiveDueDate: formatDate(task.effectiveDueDate ?? task.dueDate),
        })),
    }))
        .sort((left, right) => Number(right.tradeMatches) - Number(left.tradeMatches) || left.code.localeCompare(right.code, 'vi'));
};
function formatDate(value) {
    return value instanceof Date ? value.toISOString().slice(0, 10) : value.slice(0, 10);
}
