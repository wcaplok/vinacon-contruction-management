import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
export const PROJECT_MEMBERS = async (ctx, params) => {
    const project = await db
        .selectFrom('project')
        .select('id')
        .where('id', '=', String(params.projectId))
        .executeTakeFirst();
    if (!project)
        throw new ApiError('NOT_FOUND', 'Không tìm thấy dự án');
    const now = new Date();
    const members = await db
        .selectFrom('project_member as member')
        .innerJoin('account as account', 'account.id', 'member.account_id')
        .select([
        'member.id as memberId',
        'member.account_id as accountId',
        'account.full_name as fullName',
        'account.phone as phone',
        'account.job_title as jobTitle',
        'account.status as accountStatus',
        'member.role as role',
        'member.valid_from as validFrom',
        'member.valid_to as validTo',
    ])
        .where('member.project_id', '=', project.id)
        .$if(!params.includeEnded, (query) => query.where((eb) => eb.or([
        eb('member.valid_to', 'is', null),
        eb('member.valid_to', '>', now),
    ])))
        .orderBy('member.valid_from')
        .orderBy('member.id')
        .execute();
    if (members.length === 0)
        return [];
    const assignments = await db
        .selectFrom('area_assignment as aa')
        .innerJoin('area as a', 'a.id', 'aa.area_id')
        .innerJoin('project_section as s', 's.id', 'a.section_id')
        .select([
        'aa.member_id as memberId',
        'a.id as areaId',
        'a.code as areaCode',
        'a.name as areaName',
        's.code as sectionCode',
        's.name as sectionName',
    ])
        .where('aa.project_id', '=', project.id)
        .where('aa.valid_to', 'is', null)
        .where('aa.member_id', 'in', members.map((member) => member.memberId))
        .orderBy('s.code')
        .orderBy('a.code')
        .execute();
    const areasByMember = new Map();
    for (const assignment of assignments) {
        const memberId = String(assignment.memberId);
        const list = areasByMember.get(memberId) ?? [];
        list.push({
            id: Number(assignment.areaId),
            code: assignment.areaCode,
            name: assignment.areaName,
            sectionCode: assignment.sectionCode,
            sectionName: assignment.sectionName,
        });
        areasByMember.set(memberId, list);
    }
    return members.map((member) => {
        const assignedAreas = areasByMember.get(String(member.memberId)) ?? [];
        const isActive = member.validTo === null || new Date(member.validTo) > now;
        return {
            memberId: Number(member.memberId),
            accountId: Number(member.accountId),
            fullName: member.fullName,
            phone: member.phone,
            jobTitle: member.jobTitle,
            accountStatus: member.accountStatus,
            role: member.role,
            isActive,
            areaIds: assignedAreas.map((a) => a.id),
            areas: assignedAreas,
            validFrom: member.validFrom.toISOString(),
            validTo: member.validTo?.toISOString() ?? null,
        };
    });
};
