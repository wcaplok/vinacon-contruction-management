import { createHash } from 'node:crypto';
import { MESSAGES } from '@vinacon/shared';
import { db } from '../db/kysely';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
export async function authenticateRequest(c, options = {}) {
    const authorization = c.req.header('authorization') ?? '';
    const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
    if (!token)
        throw new ApiError('UNAUTHENTICATED', MESSAGES.SESSION_ENDED);
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const session = await db
        .selectFrom('auth_session as session')
        .innerJoin('account as account', 'account.id', 'session.account_id')
        .select([
        'session.id as sessionId',
        'session.account_id as accountId',
        'session.channel as channel',
        'session.expires_at as expiresAt',
        'session.ended_at as endedAt',
        'session.end_reason as endReason',
        'account.full_name as fullName',
        'account.phone as phone',
        'account.is_admin as isAdmin',
        'account.must_change_password as mustChangePassword',
        'account.locked_at as lockedAt',
        'account.status as status',
    ])
        .where('session.token_hash', '=', tokenHash)
        .executeTakeFirst();
    const expectedChannel = c.req.header('x-channel');
    const lockedOfflineSync = session !== undefined
        && session.endedAt !== null
        && session.endReason === 'ACCOUNT_LOCKED'
        && session.status === 'LOCKED'
        && session.lockedAt !== null
        && channelIsMobile(session.channel)
        && expectedChannel === session.channel
        && options.offlineCommand === true
        && typeof options.deviceTime === 'string'
        && Number.isFinite(Date.parse(options.deviceTime))
        && Date.parse(options.deviceTime) < session.lockedAt.getTime();
    if (!session || (session.endedAt && !lockedOfflineSync) || (session.status !== 'ACTIVE' && !lockedOfflineSync)) {
        throw new ApiError('UNAUTHENTICATED', MESSAGES.SESSION_ENDED);
    }
    const accountId = Number(session.accountId);
    const sessionId = session.sessionId;
    const channel = session.channel;
    if (expectedChannel !== channel)
        throw new ApiError('WRONG_CHANNEL', 'Phiên làm việc không thuộc kênh này');
    if (channel === 'WEB' && session.expiresAt && session.expiresAt.getTime() <= Date.now()) {
        await withAction({ accountId, actingRole: 'SYSTEM' }, 'SESSION_EXPIRE', async (trx) => {
            await trx
                .updateTable('auth_session')
                .set({ ended_at: new Date(), end_reason: 'EXPIRED' })
                .where('id', '=', sessionId)
                .where('ended_at', 'is', null)
                .execute();
        });
        throw new ApiError('SESSION_EXPIRED', MESSAGES.SESSION_EXPIRED);
    }
    const ctx = {
        accountId,
        fullName: session.fullName,
        phone: session.phone,
        isAdmin: session.isAdmin,
        mustChangePassword: session.mustChangePassword,
        channel,
        sessionId,
        projects: await loadProjectAccess(accountId),
        ...(lockedOfflineSync ? { lockedSync: true } : {}),
    };
    if (channel === 'WEB') {
        await withAction({ accountId, actingRole: 'SYSTEM' }, 'SESSION_ACTIVITY', async (trx) => {
            await trx
                .updateTable('auth_session')
                .set({ last_activity_at: new Date(), expires_at: new Date(Date.now() + 8 * 60 * 60 * 1000) })
                .where('id', '=', sessionId)
                .where('ended_at', 'is', null)
                .execute();
        });
    }
    return ctx;
}
function channelIsMobile(channel) {
    return channel === 'MOBILE';
}
export async function loadProjectAccess(accountId) {
    const projects = new Map();
    const rows = await db
        .selectFrom('project_member as member')
        .innerJoin('project as project', 'project.id', 'member.project_id')
        .select([
        'member.id as memberId',
        'member.project_id as projectId',
        'member.role as role',
        'project.code as code',
        'project.name as name',
        'project.status as status',
    ])
        .where('member.account_id', '=', String(accountId))
        .where('member.valid_to', 'is', null)
        .execute();
    for (const row of rows) {
        const projectId = Number(row.projectId);
        const role = row.role;
        let project = projects.get(projectId);
        if (!project) {
            project = { roles: new Set(), memberIds: new Map(), areaIds: new Set(), crewIds: new Set(), code: row.code, name: row.name, status: row.status };
            projects.set(projectId, project);
        }
        project.roles.add(role);
        project.memberIds.set(role, Number(row.memberId));
    }
    const areaRows = await db
        .selectFrom('area_assignment as assignment')
        .innerJoin('project_member as member', 'member.id', 'assignment.member_id')
        .select(['assignment.project_id as projectId', 'assignment.area_id as areaId'])
        .where('member.account_id', '=', String(accountId))
        .where('member.role', '=', 'COORDINATOR')
        .where('member.valid_to', 'is', null)
        .where('assignment.valid_to', 'is', null)
        .execute();
    for (const row of areaRows)
        projects.get(Number(row.projectId))?.areaIds.add(Number(row.areaId));
    const crewRows = await db
        .selectFrom('crew_member as member')
        .innerJoin('crew as crew', 'crew.id', 'member.crew_id')
        .innerJoin('project_crew as projectCrew', 'projectCrew.crew_id', 'crew.id')
        .innerJoin('project as project', 'project.id', 'projectCrew.project_id')
        .select(['project.id as projectId', 'project.code as code', 'project.name as name', 'project.status as status', 'crew.id as crewId'])
        .where('member.account_id', '=', String(accountId))
        .where('member.role', '=', 'LEADER')
        .where('member.valid_to', 'is', null)
        .where('crew.status', '=', 'ACTIVE')
        .where('projectCrew.left_on', 'is', null)
        .execute();
    for (const row of crewRows) {
        const projectId = Number(row.projectId);
        let project = projects.get(projectId);
        if (!project) {
            project = { roles: new Set(), memberIds: new Map(), areaIds: new Set(), crewIds: new Set(), code: row.code, name: row.name, status: row.status };
            projects.set(projectId, project);
        }
        project.roles.add('CREW_LEADER');
        project.crewIds.add(Number(row.crewId));
    }
    return projects;
}
