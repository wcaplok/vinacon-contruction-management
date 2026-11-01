import { sql } from 'kysely';
import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
export const CREW_PROFILE = async (ctx, params) => {
    const crew = await db.selectFrom('crew as crew')
        .innerJoin('trade as trade', 'trade.id', 'crew.trade_id')
        .leftJoin('crew_member as leader', (join) => join
        .onRef('leader.crew_id', '=', 'crew.id')
        .on('leader.role', '=', 'LEADER')
        .on('leader.valid_to', 'is', null))
        .leftJoin('account as leaderAccount', 'leaderAccount.id', 'leader.account_id')
        .select([
        'crew.id',
        'crew.code',
        'crew.name',
        'crew.trade_id',
        'trade.name as trade_name',
        'crew.status',
        'crew.note',
        'leader.id as leader_member_id',
        'leader.account_id as leader_account_id',
        'leader.full_name as leader_name',
        'leaderAccount.phone as leader_phone',
    ])
        .where('crew.id', '=', String(params.crewId))
        .executeTakeFirst();
    if (!crew)
        throw new ApiError('NOT_FOUND', 'Không tìm thấy Tổ');
    const [projectRows, memberRows, completedTasks, firstInspection, inspectionTotals, reworkCount] = await Promise.all([
        db.selectFrom('project_crew as projectCrew')
            .innerJoin('project as project', 'project.id', 'projectCrew.project_id')
            .select([
            'projectCrew.id as project_crew_id',
            'project.id as project_id',
            'project.code as project_code',
            'project.name as project_name',
            'project.status as project_status',
            sql `"projectCrew"."joined_on"::text`.as('joined_on'),
            sql `"projectCrew"."left_on"::text`.as('left_on'),
            'projectCrew.leave_reason',
        ])
            .where('projectCrew.crew_id', '=', crew.id)
            .orderBy('projectCrew.left_on', 'desc')
            .orderBy('projectCrew.joined_on', 'desc')
            .orderBy('projectCrew.id', 'desc')
            .execute(),
        db.selectFrom('crew_member')
            .select([
            'id',
            'full_name',
            'role',
            'account_id',
            'note',
            sql `valid_from::text`.as('valid_from'),
            sql `valid_to::text`.as('valid_to'),
        ])
            .where('crew_id', '=', crew.id)
            .$if(params.atDate !== undefined, (query) => query
            .where(sql.ref('valid_from'), '<=', sql `${params.atDate}::date`)
            .where((eb) => eb.or([
            eb('valid_to', 'is', null),
            eb(sql.ref('valid_to'), '>=', sql `${params.atDate}::date`),
        ])))
            .orderBy(sql `CASE WHEN role = 'LEADER' AND valid_to IS NULL THEN 0 WHEN role = 'LEADER' THEN 1 ELSE 2 END`)
            .orderBy('id')
            .execute(),
        db.selectFrom('crew_assignment as assignment')
            .innerJoin('task as task', 'task.id', 'assignment.task_id')
            .select(sql `count(DISTINCT task.id)::int`.as('count'))
            .where('assignment.crew_id', '=', crew.id)
            .where('assignment.revoked_at', 'is', null)
            .where('task.status', '=', 'COMPLETED')
            .executeTakeFirstOrThrow(),
        db.selectFrom('v_first_inspection')
            .select([
            sql `count(*)::int`.as('total'),
            sql `count(*) FILTER (WHERE conclusion = 'PASS')::int`.as('passed'),
        ])
            .where('crew_id', '=', crew.id)
            .executeTakeFirstOrThrow(),
        db.selectFrom('inspection')
            .select([
            sql `count(*)::int`.as('total'),
            sql `count(*) FILTER (WHERE conclusion = 'PASS')::int`.as('passed'),
            sql `count(*) FILTER (WHERE conclusion = 'FAIL')::int`.as('failed'),
        ])
            .where('crew_id', '=', crew.id)
            .where('apply_status', '<>', 'NOT_APPLIED')
            .executeTakeFirstOrThrow(),
        db.selectFrom('inspection as inspection')
            .select(sql `count(*)::int`.as('count'))
            .where('inspection.crew_id', '=', crew.id)
            .where('inspection.apply_status', '<>', 'NOT_APPLIED')
            .where('inspection.conclusion', '=', 'FAIL')
            .where(sql `NOT EXISTS (
        SELECT 1 FROM vinacon.issue issue
        WHERE issue.inspection_id = inspection.id
          AND issue.external_cause = true
          AND issue.status = 'CLOSED'
      )`)
            .executeTakeFirstOrThrow(),
    ]);
    const canSeePhone = ctx.isAdmin || projectRows.some((project) => project.left_on === null && ctx.projects.has(Number(project.project_id)));
    const leaderHistory = await db.selectFrom('crew_member as member')
        .innerJoin('account as account', 'account.id', 'member.account_id')
        .select([
        'member.id',
        'member.account_id',
        'member.full_name',
        'account.phone',
        sql `member.valid_from::text`.as('valid_from'),
        sql `member.valid_to::text`.as('valid_to'),
        'member.note',
    ])
        .where('member.crew_id', '=', crew.id)
        .where('member.role', '=', 'LEADER')
        .orderBy('member.valid_from', 'desc')
        .orderBy('member.id', 'desc')
        .execute();
    const projectIds = [...ctx.projects.keys()].map(String);
    const tasks = projectIds.length === 0
        ? []
        : await db.selectFrom('crew_assignment as assignment')
            .innerJoin('task as task', 'task.id', 'assignment.task_id')
            .innerJoin('project as project', 'project.id', 'task.project_id')
            .select([
            'task.id',
            'task.project_id',
            'project.code as project_code',
            'task.code',
            'task.name',
            'task.status',
        ])
            .where('assignment.crew_id', '=', crew.id)
            .where('assignment.revoked_at', 'is', null)
            .where('task.project_id', 'in', projectIds)
            .distinct()
            .orderBy('task.project_id')
            .orderBy('task.code')
            .execute();
    const firstPassTotal = Number(firstInspection.total);
    const firstPassPassed = Number(firstInspection.passed);
    return {
        crew: {
            id: Number(crew.id),
            code: crew.code,
            name: crew.name,
            tradeId: Number(crew.trade_id),
            tradeName: crew.trade_name,
            status: crew.status,
            note: crew.note,
            leader: crew.leader_member_id === null ? null : {
                id: Number(crew.leader_member_id),
                accountId: Number(crew.leader_account_id),
                fullName: crew.leader_name,
                phone: canSeePhone ? crew.leader_phone : null,
            },
        },
        leaderHistory: leaderHistory.map((member) => ({
            id: Number(member.id),
            accountId: Number(member.account_id),
            fullName: member.full_name,
            phone: canSeePhone ? member.phone : null,
            validFrom: member.valid_from,
            validTo: member.valid_to,
            note: member.note,
        })),
        members: memberRows.map((member) => ({
            id: Number(member.id),
            fullName: member.full_name,
            role: member.role,
            accountId: member.account_id === null ? null : Number(member.account_id),
            note: member.note,
            validFrom: member.valid_from,
            validTo: member.valid_to,
        })),
        projects: projectRows.map((project) => ({
            projectCrewId: Number(project.project_crew_id),
            projectId: Number(project.project_id),
            code: project.project_code,
            name: project.project_name,
            status: project.project_status,
            joinedOn: project.joined_on,
            leftOn: project.left_on,
            leaveReason: project.leave_reason,
        })),
        stats: {
            completedTasks: Number(completedTasks.count),
            firstPassRate: firstPassTotal === 0 ? null : Math.round(firstPassPassed / firstPassTotal * 1000) / 10,
            firstPassPassed,
            firstPassTotal,
            reworkCount: Number(reworkCount.count),
            inspectionTotal: Number(inspectionTotals.total),
            inspectionPassed: Number(inspectionTotals.passed),
            inspectionFailed: Number(inspectionTotals.failed),
        },
        tasks: tasks.map((task) => ({
            id: Number(task.id),
            projectId: Number(task.project_id),
            projectCode: task.project_code,
            code: task.code,
            name: task.name,
            status: task.status,
        })),
    };
};
