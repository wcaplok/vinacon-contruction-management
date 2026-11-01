import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import { reassignForAccount } from '../services/issue-handler';
import { notify } from '../services/notify';
export const ACCOUNT_LOCK = async (rawCtx, input) => {
    const ctx = requireContext(rawCtx);
    const result = await withAction(actionContext(ctx), 'ACCOUNT_LOCK', async (trx) => {
        const account = await trx
            .selectFrom('account')
            .select(['id', 'full_name', 'status'])
            .where('id', '=', String(input.accountId))
            .forUpdate()
            .executeTakeFirst();
        if (!account)
            throw new ApiError('NOT_FOUND', 'Không tìm thấy tài khoản');
        if (account.status === 'LOCKED')
            throw new ApiError('RULE', 'Tài khoản đã khóa', { rule: 'FR-02' });
        const [leaders, memberships, issues] = await Promise.all([
            trx.selectFrom('crew_member as member').innerJoin('crew as crew', 'crew.id', 'member.crew_id')
                .select(['crew.id as id', 'crew.code as code', 'crew.name as name'])
                .where('member.account_id', '=', String(input.accountId)).where('member.role', '=', 'LEADER').where('member.valid_to', 'is', null).execute(),
            trx.selectFrom('project_member as member').innerJoin('project as project', 'project.id', 'member.project_id')
                .select(['project.id as id', 'project.code as code', 'project.name as name', 'member.role as role'])
                .where('member.account_id', '=', String(input.accountId)).where('member.valid_to', 'is', null).execute(),
            trx.selectFrom('issue as issue').innerJoin('task as task', 'task.id', 'issue.task_id').innerJoin('project as project', 'project.id', 'task.project_id')
                .select(['project.id as id', 'project.code as code', 'project.name as name'])
                .where('issue.handler_id', '=', String(input.accountId)).where('issue.status', '<>', 'CLOSED').execute(),
        ]);
        await trx.updateTable('account').set({ status: 'LOCKED', lock_reason: input.reason, locked_at: new Date() }).where('id', '=', String(input.accountId)).execute();
        const transferredIssues = await reassignForAccount(trx, input.accountId);
        const projects = new Map();
        for (const membership of memberships) {
            const projectId = Number(membership.id);
            const current = projects.get(projectId) ?? { code: membership.code, name: membership.name, holdingCount: 0 };
            current.holdingCount += 1;
            projects.set(projectId, current);
        }
        for (const issue of issues) {
            const projectId = Number(issue.id);
            const current = projects.get(projectId) ?? { code: issue.code, name: issue.name, holdingCount: 0 };
            current.holdingCount += 1;
            projects.set(projectId, current);
        }
        for (const leader of leaders) {
            const crewProjectRows = await trx
                .selectFrom('project_crew as projectCrew')
                .innerJoin('project as project', 'project.id', 'projectCrew.project_id')
                .select(['project.id as id', 'project.code as code', 'project.name as name'])
                .where('projectCrew.crew_id', '=', leader.id)
                .where('projectCrew.left_on', 'is', null)
                .execute();
            for (const row of crewProjectRows) {
                const projectId = Number(row.id);
                const current = projects.get(projectId) ?? { code: row.code, name: row.name, holdingCount: 0 };
                current.holdingCount += 1;
                projects.set(projectId, current);
            }
        }
        for (const [projectId, project] of projects) {
            const holdingSummary = `${project.holdingCount} mục đang giữ`;
            await notify(trx, 'ACCOUNT_LOCKED_WITH_HOLDINGS', {
                accountId: input.accountId,
                accountName: account.full_name,
                projectId,
                holdingSummary: `${project.code}: ${holdingSummary}`,
            });
        }
        return {
            id: Number(account.id),
            data: {
                holdings: {
                    leaderOf: leaders.map((row) => ({ id: Number(row.id), code: row.code, name: row.name })),
                    memberships: memberships.map((row) => ({ id: Number(row.id), code: row.code, name: row.name, role: row.role })),
                    openIssues: issues.map((row) => ({ id: Number(row.id), code: row.code, name: row.name })),
                    transferredIssues,
                },
            },
        };
    }, { reason: input.reason });
    return { ok: true, id: result.id, data: result.data };
};
