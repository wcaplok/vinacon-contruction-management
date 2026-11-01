import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
export const PROJECT_STRUCTURE = async (_ctx, params) => {
    const project = await db
        .selectFrom('project')
        .select('id')
        .where('id', '=', String(params.projectId))
        .executeTakeFirst();
    if (!project)
        throw new ApiError('NOT_FOUND', 'Không tìm thấy dự án');
    const sections = await db
        .selectFrom('project_section')
        .selectAll()
        .where('project_id', '=', project.id)
        .orderBy('id')
        .execute();
    const areas = await db
        .selectFrom('area')
        .selectAll()
        .where('project_id', '=', project.id)
        .orderBy('id')
        .execute();
    const taskCounts = await db
        .selectFrom('task')
        .select(['area_id as areaId', (eb) => eb.fn.count('id').as('count')])
        .where('project_id', '=', project.id)
        .groupBy('area_id')
        .execute();
    const taskCountMap = new Map();
    for (const row of taskCounts) {
        taskCountMap.set(Number(row.areaId), Number(row.count));
    }
    const assignmentCounts = await db
        .selectFrom('area_assignment')
        .select(['area_id as areaId', (eb) => eb.fn.count('id').as('count')])
        .where('project_id', '=', project.id)
        .groupBy('area_id')
        .execute();
    const assignmentCountMap = new Map();
    for (const row of assignmentCounts) {
        assignmentCountMap.set(Number(row.areaId), Number(row.count));
    }
    const activeCoordinators = await db
        .selectFrom('area_assignment as aa')
        .innerJoin('project_member as pm', 'pm.id', 'aa.member_id')
        .innerJoin('account as ac', 'ac.id', 'pm.account_id')
        .select([
        'aa.area_id as areaId',
        'ac.full_name as fullName',
    ])
        .where('aa.project_id', '=', project.id)
        .where('aa.valid_to', 'is', null)
        .where('pm.valid_to', 'is', null)
        .where('pm.role', '=', 'COORDINATOR')
        .where('ac.status', '=', 'ACTIVE')
        .orderBy('aa.valid_from')
        .orderBy('aa.id')
        .execute();
    const coordinatorMap = new Map();
    for (const row of activeCoordinators) {
        const areaId = Number(row.areaId);
        const list = coordinatorMap.get(areaId) ?? [];
        list.push(row.fullName);
        coordinatorMap.set(areaId, list);
    }
    const sectionAreasMap = new Map();
    for (const a of areas) {
        const areaId = Number(a.id);
        const secId = Number(a.section_id);
        const tCount = taskCountMap.get(areaId) ?? 0;
        const aCount = assignmentCountMap.get(areaId) ?? 0;
        const coords = coordinatorMap.get(areaId) ?? [];
        const areaItem = {
            id: areaId,
            code: a.code,
            name: a.name,
            locationDesc: a.location_desc,
            isActive: a.is_active,
            canDelete: tCount === 0 && aCount === 0,
            taskCount: tCount,
            coordinatorNames: coords,
        };
        const list = sectionAreasMap.get(secId) ?? [];
        list.push(areaItem);
        sectionAreasMap.set(secId, list);
    }
    return {
        sections: sections.map((s) => {
            const secId = Number(s.id);
            const sAreas = sectionAreasMap.get(secId) ?? [];
            const sectionTaskCount = sAreas.reduce((sum, a) => sum + a.taskCount, 0);
            return {
                id: secId,
                code: s.code,
                name: s.name,
                isActive: s.is_active,
                canDelete: sAreas.length === 0,
                taskCount: sectionTaskCount,
                areas: sAreas,
            };
        }),
    };
};
