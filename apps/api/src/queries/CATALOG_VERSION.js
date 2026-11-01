import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
export const CATALOG_VERSION = async (_ctx, params) => {
    const version = await db
        .selectFrom('catalog_version as version')
        .select([
        'version.id as id',
        'version.work_type_id as workTypeId',
        'version.version_no as versionNo',
        'version.status as status',
        'version.change_note as changeNote',
        'version.return_reason as returnReason',
    ])
        .where('version.id', '=', String(params.versionId))
        .executeTakeFirst();
    if (!version)
        throw new ApiError('NOT_FOUND', 'Không tìm thấy phiên bản danh mục');
    const [checklistItems, inspectionPoints] = await Promise.all([
        db.selectFrom('checklist_item')
            .select(['id', 'item_group', 'content', 'is_mandatory', 'sort_order'])
            .where('version_id', '=', version.id)
            .orderBy('sort_order')
            .orderBy('id')
            .execute(),
        db.selectFrom('inspection_point')
            .select(['id', 'name', 'timing', 'sort_order'])
            .where('version_id', '=', version.id)
            .orderBy('sort_order')
            .orderBy('id')
            .execute(),
    ]);
    const pointIds = inspectionPoints.map((point) => point.id);
    const criteria = pointIds.length === 0
        ? []
        : await db.selectFrom('inspection_criterion')
            .select(['id', 'point_id', 'content', 'method_tolerance', 'sort_order'])
            .where('point_id', 'in', pointIds)
            .orderBy('sort_order')
            .orderBy('id')
            .execute();
    const criteriaByPoint = new Map();
    for (const criterion of criteria) {
        const key = String(criterion.point_id);
        const group = criteriaByPoint.get(key) ?? [];
        group.push(criterion);
        criteriaByPoint.set(key, group);
    }
    return {
        id: Number(version.id),
        workTypeId: Number(version.workTypeId),
        versionNo: Number(version.versionNo),
        status: version.status,
        changeNote: version.changeNote,
        returnReason: version.returnReason,
        checklistItems: checklistItems.map((item) => ({
            id: Number(item.id),
            group: item.item_group,
            content: item.content,
            isMandatory: item.is_mandatory,
        })),
        inspectionPoints: inspectionPoints.map((point) => ({
            id: Number(point.id),
            name: point.name,
            timing: point.timing,
            criteria: (criteriaByPoint.get(String(point.id)) ?? []).map((criterion) => ({
                id: Number(criterion.id),
                content: criterion.content,
                methodTolerance: criterion.method_tolerance,
            })),
        })),
    };
};
