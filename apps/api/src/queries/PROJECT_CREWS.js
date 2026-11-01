import { sql } from 'kysely';
import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
export const PROJECT_CREWS = async (_ctx, params) => {
    const project = await db
        .selectFrom('project')
        .select('id')
        .where('id', '=', String(params.projectId))
        .executeTakeFirst();
    if (!project)
        throw new ApiError('NOT_FOUND', 'Không tìm thấy dự án');
    const rows = await db
        .selectFrom('project_crew as pc')
        .innerJoin('crew as c', 'c.id', 'pc.crew_id')
        .innerJoin('trade as t', 't.id', 'c.trade_id')
        .leftJoin('crew_member as leader', (join) => join
        .onRef('leader.crew_id', '=', 'c.id')
        .on('leader.role', '=', 'LEADER')
        .on('leader.valid_to', 'is', null))
        .leftJoin('account as leaderAcc', 'leaderAcc.id', 'leader.account_id')
        .select([
        'pc.id as projectCrewId',
        'c.id as crewId',
        'c.code as code',
        'c.name as name',
        'c.trade_id as tradeId',
        't.name as tradeName',
        'c.status as crewStatus',
        'leader.full_name as leaderName',
        'leaderAcc.phone as leaderPhone',
        sql `"pc"."joined_on"::text`.as('joinedOn'),
        sql `"pc"."left_on"::text`.as('leftOn'),
        'pc.leave_reason as leaveReason',
        sql `(
        SELECT count(DISTINCT task.id)::int
        FROM vinacon.crew_assignment a
        JOIN vinacon.task task ON task.id = a.task_id
        WHERE a.crew_id = pc.crew_id
          AND task.project_id = pc.project_id
          AND a.revoked_at IS NULL
          AND task.status NOT IN ('COMPLETED', 'CANCELLED')
      )`.as('openTaskCount'),
        sql `(
        SELECT count(DISTINCT task.id)::int
        FROM vinacon.crew_assignment a
        JOIN vinacon.task task ON task.id = a.task_id
        WHERE a.crew_id = pc.crew_id
          AND task.project_id = pc.project_id
      )`.as('taskCount'),
    ])
        .where('pc.project_id', '=', project.id)
        .$if(!params.includeLeft, (query) => query.where('pc.left_on', 'is', null))
        .orderBy(sql `CASE WHEN "pc"."left_on" IS NULL THEN 0 ELSE 1 END`, 'asc')
        .orderBy('c.code', 'asc')
        .orderBy('pc.joined_on', 'desc')
        .orderBy('pc.id', 'desc')
        .execute();
    return rows.map((row) => ({
        projectCrewId: Number(row.projectCrewId),
        crewId: Number(row.crewId),
        code: row.code,
        name: row.name,
        tradeId: Number(row.tradeId),
        tradeName: row.tradeName,
        crewStatus: row.crewStatus,
        leaderName: row.leaderName ?? null,
        leaderPhone: row.leaderPhone ?? null,
        joinedOn: row.joinedOn,
        leftOn: row.leftOn ?? null,
        leaveReason: row.leaveReason ?? null,
        openTaskCount: Number(row.openTaskCount ?? 0),
        taskCount: Number(row.taskCount ?? 0),
    }));
};
