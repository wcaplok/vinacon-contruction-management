import { db } from '../db/kysely';
import { setAction } from '../db/withAction';
import { notify } from './notify';
const noHandlerPermissionReason = 'Người xử lý không còn quyền trên Công việc';
export async function reporterRightsHolders(issue) {
    const origin = await db
        .selectFrom('audit_log')
        .select(['actor_id as actorId', 'actor_role as actorRole'])
        .where('object_type', '=', 'issue')
        .where('object_id', '=', String(issue.id))
        .where('action', '=', 'ISSUE_CREATE')
        .orderBy('id', 'asc')
        .executeTakeFirst();
    if (!origin || origin.actorId === null || Number(origin.actorId) !== issue.reporterId)
        return [];
    const rights = new Map();
    const add = (accountId, role) => rights.set(`${accountId}:${role}`, { accountId, role });
    if (origin.actorRole === 'CREW_LEADER') {
        const leader = issue.crewId === null
            ? null
            : await activeLeaderForTaskCrew(issue.taskId, issue.projectId, issue.crewId);
        if (leader !== null)
            add(leader, 'CREW_LEADER');
        else
            await addAreaOrProjectHandlers(rights, issue.projectId, issue.areaId);
    }
    else if (origin.actorRole === 'QC') {
        const stillQc = await isActiveProjectMember(issue.reporterId, issue.projectId, 'QC');
        const holders = stillQc ? [issue.reporterId] : await activeProjectMembers(issue.projectId, 'QC');
        for (const accountId of holders)
            add(accountId, 'QC');
    }
    else if (origin.actorRole === 'COORDINATOR') {
        const reporterAssigned = await isActiveAreaCoordinator(issue.reporterId, issue.projectId, issue.areaId);
        const coordinators = reporterAssigned
            ? [issue.reporterId]
            : await activeAreaCoordinators(issue.projectId, issue.areaId);
        if (coordinators.length) {
            for (const accountId of coordinators)
                add(accountId, 'COORDINATOR');
        }
        else {
            for (const accountId of await activeProjectMembers(issue.projectId, 'PROJECT_MANAGER')) {
                add(accountId, 'PROJECT_MANAGER');
            }
        }
    }
    else if (origin.actorRole === 'PROJECT_MANAGER') {
        const reporterIsManager = await isActiveProjectMember(issue.reporterId, issue.projectId, 'PROJECT_MANAGER');
        const managers = reporterIsManager
            ? [issue.reporterId]
            : await activeProjectMembers(issue.projectId, 'PROJECT_MANAGER');
        for (const accountId of managers)
            add(accountId, 'PROJECT_MANAGER');
    }
    return [...rights.values()];
}
export async function reassignForAccount(trx, accountId) {
    const issues = await trx
        .selectFrom('issue as issue')
        .innerJoin('task as task', 'task.id', 'issue.task_id')
        .leftJoin('crew_assignment as assignment', (join) => join.onRef('assignment.task_id', '=', 'task.id').on('assignment.revoked_at', 'is', null))
        .select([
        'issue.id as issueId',
        'issue.level as level',
        'issue.handler_id as handlerId',
        'task.project_id as projectId',
        'task.area_id as areaId',
        'task.id as taskId',
        'assignment.crew_id as crewId',
    ])
        .where('issue.handler_id', '=', String(accountId))
        .where('issue.status', '<>', 'CLOSED')
        .forUpdate('issue')
        .execute();
    let transferred = 0;
    for (const issue of issues) {
        const nextHandlerId = await handlerFor(trx, issue.level, Number(issue.projectId), Number(issue.areaId), issue.crewId === null ? null : Number(issue.crewId), accountId);
        if (nextHandlerId === null || nextHandlerId === Number(issue.handlerId))
            continue;
        await setAction(trx, 'ISSUE_TRANSFER', noHandlerPermissionReason);
        await trx.updateTable('issue').set({ handler_id: nextHandlerId, handler_since: new Date() }).where('id', '=', issue.issueId).execute();
        await notify(trx, 'ISSUE_TRANSFERRED', { issueId: Number(issue.issueId) });
        transferred += 1;
    }
    return transferred;
}
export async function reassignForProject(trx, projectId) {
    const issues = await trx
        .selectFrom('issue as issue')
        .innerJoin('task as task', 'task.id', 'issue.task_id')
        .leftJoin('crew_assignment as assignment', (join) => join
        .onRef('assignment.task_id', '=', 'task.id')
        .on('assignment.revoked_at', 'is', null))
        .select([
        'issue.id as issueId',
        'issue.level as level',
        'issue.handler_id as handlerId',
        'issue.crew_id as crewId',
        'task.project_id as projectId',
        'task.area_id as areaId',
        'assignment.crew_id as assignedCrewId',
    ])
        .where('task.project_id', '=', String(projectId))
        .where('issue.status', '<>', 'CLOSED')
        .forUpdate('issue')
        .execute();
    let transferred = 0;
    for (const issue of issues) {
        const handlerId = Number(issue.handlerId);
        const crewId = issue.crewId === null
            ? issue.assignedCrewId === null ? null : Number(issue.assignedCrewId)
            : Number(issue.crewId);
        const issueContext = {
            level: issue.level,
            projectId: Number(issue.projectId),
            areaId: Number(issue.areaId),
            crewId,
            handlerId,
        };
        if (await handlerHasPermission(trx, issueContext))
            continue;
        const nextHandlerId = await handlerFor(trx, issue.level, Number(issue.projectId), Number(issue.areaId), crewId, handlerId);
        if (nextHandlerId === null || nextHandlerId === handlerId)
            continue;
        await setAction(trx, 'ISSUE_TRANSFER', noHandlerPermissionReason);
        await trx.updateTable('issue')
            .set({ handler_id: nextHandlerId, handler_since: new Date() })
            .where('id', '=', issue.issueId)
            .execute();
        await notify(trx, 'ISSUE_TRANSFERRED', { issueId: Number(issue.issueId) });
        transferred += 1;
    }
    return transferred;
}
export async function reassignForCrewLeaderChange(trx, crewId, oldLeaderAccountId) {
    const issues = await trx
        .selectFrom('issue as issue')
        .innerJoin('task as task', 'task.id', 'issue.task_id')
        .leftJoin('crew_assignment as assignment', (join) => join
        .onRef('assignment.task_id', '=', 'task.id')
        .on('assignment.revoked_at', 'is', null))
        .select([
        'issue.id as issueId',
        'issue.level as level',
        'issue.handler_id as handlerId',
        'issue.crew_id as issueCrewId',
        'task.project_id as projectId',
        'task.area_id as areaId',
    ])
        .where('issue.handler_id', '=', String(oldLeaderAccountId))
        .where('issue.status', '<>', 'CLOSED')
        .where((eb) => eb.or([
        eb('assignment.crew_id', '=', String(crewId)),
        eb('issue.crew_id', '=', String(crewId)),
    ]))
        .forUpdate('issue')
        .execute();
    let transferred = 0;
    for (const issue of issues) {
        const issueCrewId = issue.issueCrewId === null ? crewId : Number(issue.issueCrewId);
        const nextHandlerId = await handlerFor(trx, issue.level, Number(issue.projectId), Number(issue.areaId), issueCrewId, oldLeaderAccountId);
        if (nextHandlerId === null || nextHandlerId === Number(issue.handlerId))
            continue;
        await setAction(trx, 'ISSUE_TRANSFER', noHandlerPermissionReason);
        await trx.updateTable('issue')
            .set({ handler_id: nextHandlerId, handler_since: new Date() })
            .where('id', '=', issue.issueId)
            .execute();
        await notify(trx, 'ISSUE_TRANSFERRED', { issueId: Number(issue.issueId) });
        transferred += 1;
    }
    return transferred;
}
export async function reassignForTask(trx, taskId) {
    const issues = await trx
        .selectFrom('issue as issue')
        .innerJoin('task as task', 'task.id', 'issue.task_id')
        .leftJoin('crew_assignment as assignment', (join) => join
        .onRef('assignment.task_id', '=', 'task.id')
        .on('assignment.revoked_at', 'is', null))
        .select([
        'issue.id as issueId',
        'issue.level as level',
        'issue.handler_id as handlerId',
        'issue.crew_id as issueCrewId',
        'task.project_id as projectId',
        'task.area_id as areaId',
        'assignment.crew_id as assignedCrewId',
    ])
        .where('issue.task_id', '=', String(taskId))
        .where('issue.status', '<>', 'CLOSED')
        .forUpdate('issue')
        .execute();
    let transferred = 0;
    for (const issue of issues) {
        const handlerId = Number(issue.handlerId);
        const crewId = issue.issueCrewId === null
            ? issue.assignedCrewId === null ? null : Number(issue.assignedCrewId)
            : Number(issue.issueCrewId);
        const issueContext = {
            level: issue.level,
            projectId: Number(issue.projectId),
            areaId: Number(issue.areaId),
            crewId,
            handlerId,
        };
        if (await handlerHasPermission(trx, issueContext))
            continue;
        const nextHandlerId = await handlerFor(trx, issue.level, Number(issue.projectId), Number(issue.areaId), crewId, handlerId);
        if (nextHandlerId === null || nextHandlerId === handlerId)
            continue;
        await setAction(trx, 'ISSUE_TRANSFER', noHandlerPermissionReason);
        await trx.updateTable('issue')
            .set({ handler_id: nextHandlerId, handler_since: new Date() })
            .where('id', '=', issue.issueId)
            .execute();
        await notify(trx, 'ISSUE_TRANSFERRED', { issueId: Number(issue.issueId) });
        transferred += 1;
    }
    return transferred;
}
export function handlerForTaskLevel(trx, level, projectId, areaId, crewId) {
    return handlerFor(trx, level, projectId, areaId, crewId, -1);
}
async function handlerFor(trx, level, projectId, areaId, crewId, excludedAccountId) {
    if (level === 'CREW' && crewId !== null) {
        const leader = await trx
            .selectFrom('crew_member as member')
            .innerJoin('crew as crew', 'crew.id', 'member.crew_id')
            .innerJoin('project_crew as projectCrew', 'projectCrew.crew_id', 'crew.id')
            .innerJoin('account as account', 'account.id', 'member.account_id')
            .select('member.account_id as accountId')
            .where('member.crew_id', '=', String(crewId))
            .where('member.role', '=', 'LEADER')
            .where('member.valid_to', 'is', null)
            .where('crew.status', '=', 'ACTIVE')
            .where('projectCrew.project_id', '=', String(projectId))
            .where('projectCrew.left_on', 'is', null)
            .where('account.status', '=', 'ACTIVE')
            .where('account.id', '<>', String(excludedAccountId))
            .executeTakeFirst();
        if (leader)
            return Number(leader.accountId);
    }
    if (level !== 'PROJECT') {
        const coordinator = await trx
            .selectFrom('area_assignment as assignment')
            .innerJoin('project_member as member', 'member.id', 'assignment.member_id')
            .innerJoin('account as account', 'account.id', 'member.account_id')
            .select('member.account_id as accountId')
            .where('assignment.area_id', '=', String(areaId))
            .where('assignment.project_id', '=', String(projectId))
            .where('assignment.valid_to', 'is', null)
            .where('member.role', '=', 'COORDINATOR')
            .where('member.valid_to', 'is', null)
            .where('account.status', '=', 'ACTIVE')
            .where('account.id', '<>', String(excludedAccountId))
            .orderBy('assignment.valid_from')
            .orderBy('assignment.id')
            .executeTakeFirst();
        if (coordinator)
            return Number(coordinator.accountId);
    }
    const manager = await trx
        .selectFrom('project_member as member')
        .innerJoin('account as account', 'account.id', 'member.account_id')
        .select('member.account_id as accountId')
        .where('member.project_id', '=', String(projectId))
        .where('member.role', '=', 'PROJECT_MANAGER')
        .where('member.valid_to', 'is', null)
        .where('account.status', '=', 'ACTIVE')
        .where('account.id', '<>', String(excludedAccountId))
        .orderBy('member.valid_from')
        .orderBy('member.id')
        .executeTakeFirst();
    if (manager)
        return Number(manager.accountId);
    return null;
}
async function handlerHasPermission(trx, issue) {
    const account = await trx.selectFrom('account').select('status').where('id', '=', String(issue.handlerId)).executeTakeFirst();
    if (account?.status !== 'ACTIVE')
        return false;
    const projectManager = await trx
        .selectFrom('project_member')
        .select('id')
        .where('project_id', '=', String(issue.projectId))
        .where('account_id', '=', String(issue.handlerId))
        .where('role', '=', 'PROJECT_MANAGER')
        .where('valid_to', 'is', null)
        .executeTakeFirst();
    if (projectManager)
        return true;
    if (issue.level === 'PROJECT')
        return false;
    const coordinator = await trx
        .selectFrom('area_assignment as assignment')
        .innerJoin('project_member as member', 'member.id', 'assignment.member_id')
        .select('member.id')
        .where('assignment.project_id', '=', String(issue.projectId))
        .where('assignment.area_id', '=', String(issue.areaId))
        .where('assignment.valid_to', 'is', null)
        .where('member.account_id', '=', String(issue.handlerId))
        .where('member.role', '=', 'COORDINATOR')
        .where('member.valid_to', 'is', null)
        .executeTakeFirst();
    if (coordinator)
        return true;
    if (issue.level !== 'CREW' || issue.crewId === null)
        return false;
    const leader = await trx
        .selectFrom('crew_member as member')
        .innerJoin('crew as crew', 'crew.id', 'member.crew_id')
        .innerJoin('project_crew as projectCrew', 'projectCrew.crew_id', 'crew.id')
        .select('member.id')
        .where('member.crew_id', '=', String(issue.crewId))
        .where('member.account_id', '=', String(issue.handlerId))
        .where('member.role', '=', 'LEADER')
        .where('member.valid_to', 'is', null)
        .where('crew.status', '=', 'ACTIVE')
        .where('projectCrew.project_id', '=', String(issue.projectId))
        .where('projectCrew.left_on', 'is', null)
        .executeTakeFirst();
    return Boolean(leader);
}
async function activeLeaderForTaskCrew(taskId, projectId, crewId) {
    const row = await db
        .selectFrom('crew_assignment as assignment')
        .innerJoin('project_crew as projectCrew', (join) => join
        .onRef('projectCrew.crew_id', '=', 'assignment.crew_id')
        .on('projectCrew.left_on', 'is', null))
        .innerJoin('crew as crew', (join) => join
        .onRef('crew.id', '=', 'assignment.crew_id')
        .on('crew.status', '=', 'ACTIVE'))
        .innerJoin('crew_member as member', (join) => join
        .onRef('member.crew_id', '=', 'crew.id')
        .on('member.role', '=', 'LEADER')
        .on('member.valid_to', 'is', null))
        .innerJoin('account as account', (join) => join
        .onRef('account.id', '=', 'member.account_id')
        .on('account.status', '=', 'ACTIVE'))
        .select('member.account_id as accountId')
        .where('assignment.task_id', '=', String(taskId))
        .where('assignment.crew_id', '=', String(crewId))
        .where('assignment.revoked_at', 'is', null)
        .where('projectCrew.project_id', '=', String(projectId))
        .executeTakeFirst();
    return row?.accountId == null ? null : Number(row.accountId);
}
async function addAreaOrProjectHandlers(rights, projectId, areaId) {
    const coordinators = await activeAreaCoordinators(projectId, areaId);
    if (coordinators.length) {
        for (const accountId of coordinators) {
            rights.set(`${accountId}:COORDINATOR`, { accountId, role: 'COORDINATOR' });
        }
    }
    else {
        for (const accountId of await activeProjectMembers(projectId, 'PROJECT_MANAGER')) {
            rights.set(`${accountId}:PROJECT_MANAGER`, { accountId, role: 'PROJECT_MANAGER' });
        }
    }
}
async function activeAreaCoordinators(projectId, areaId) {
    const rows = await db
        .selectFrom('area_assignment as assignment')
        .innerJoin('project_member as member', 'member.id', 'assignment.member_id')
        .innerJoin('account as account', 'account.id', 'member.account_id')
        .select('member.account_id as accountId')
        .where('assignment.project_id', '=', String(projectId))
        .where('assignment.area_id', '=', String(areaId))
        .where('assignment.valid_to', 'is', null)
        .where('member.project_id', '=', String(projectId))
        .where('member.role', '=', 'COORDINATOR')
        .where('member.valid_to', 'is', null)
        .where('account.status', '=', 'ACTIVE')
        .execute();
    return rows.map((row) => Number(row.accountId));
}
async function activeProjectMembers(projectId, role) {
    const rows = await db
        .selectFrom('project_member as member')
        .innerJoin('account as account', 'account.id', 'member.account_id')
        .select('member.account_id as accountId')
        .where('member.project_id', '=', String(projectId))
        .where('member.role', '=', role)
        .where('member.valid_to', 'is', null)
        .where('account.status', '=', 'ACTIVE')
        .execute();
    return rows.map((row) => Number(row.accountId));
}
async function isActiveAreaCoordinator(accountId, projectId, areaId) {
    const row = await db
        .selectFrom('area_assignment as assignment')
        .innerJoin('project_member as member', 'member.id', 'assignment.member_id')
        .innerJoin('account as account', 'account.id', 'member.account_id')
        .select('member.id')
        .where('assignment.project_id', '=', String(projectId))
        .where('assignment.area_id', '=', String(areaId))
        .where('assignment.valid_to', 'is', null)
        .where('member.account_id', '=', String(accountId))
        .where('member.role', '=', 'COORDINATOR')
        .where('member.valid_to', 'is', null)
        .where('account.status', '=', 'ACTIVE')
        .executeTakeFirst();
    return row !== undefined;
}
async function isActiveProjectMember(accountId, projectId, role) {
    const row = await db
        .selectFrom('project_member as member')
        .innerJoin('account as account', 'account.id', 'member.account_id')
        .select('member.id')
        .where('member.project_id', '=', String(projectId))
        .where('member.account_id', '=', String(accountId))
        .where('member.role', '=', role)
        .where('member.valid_to', 'is', null)
        .where('account.status', '=', 'ACTIVE')
        .executeTakeFirst();
    return row !== undefined;
}
