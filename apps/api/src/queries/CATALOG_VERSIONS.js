import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
import { sql } from 'kysely';
export const CATALOG_VERSIONS = async (_ctx, params) => {
    const workType = await db
        .selectFrom('work_type')
        .select('id')
        .where('id', '=', String(params.workTypeId))
        .executeTakeFirst();
    if (!workType)
        throw new ApiError('NOT_FOUND', 'Không tìm thấy Loại công việc');
    const rows = await db
        .selectFrom('catalog_version as version')
        .leftJoin('account as drafter', 'drafter.id', 'version.drafted_by')
        .leftJoin('account as issuer', 'issuer.id', 'version.issued_by')
        .select([
        'version.id as id',
        'version.version_no as versionNo',
        'version.status as status',
        'drafter.full_name as draftedByName',
        'issuer.full_name as issuedByName',
        'version.issued_at as issuedAt',
        'version.change_note as changeNote',
        'version.return_reason as returnReason',
    ])
        .where('version.work_type_id', '=', workType.id)
        .orderBy('version.version_no', 'desc')
        .orderBy('version.id', 'desc')
        .execute();
    if (rows.length === 0)
        return [];
    const versionIds = rows.map((row) => String(row.id));
    const [taskCounts, supersededChanges] = await Promise.all([
        db.selectFrom('task')
            .select(['catalog_version_id as versionId', (eb) => eb.fn.count('id').as('taskCount')])
            .where('catalog_version_id', 'in', versionIds)
            .groupBy('catalog_version_id')
            .execute(),
        db.selectFrom('audit_log')
            .select(['object_id as versionId', 'occurred_at as supersededAt'])
            .where('object_type', '=', 'catalog_version')
            .where('object_id', 'in', versionIds)
            .where(sql `new_values ->> 'status' = 'SUPERSEDED'`)
            .orderBy('occurred_at', 'desc')
            .orderBy('id', 'desc')
            .execute(),
    ]);
    const taskCountByVersion = new Map(taskCounts.map((row) => [String(row.versionId), Number(row.taskCount)]));
    const supersededAtByVersion = new Map();
    for (const change of supersededChanges) {
        if (!supersededAtByVersion.has(change.versionId)) {
            supersededAtByVersion.set(change.versionId, change.supersededAt.toISOString());
        }
    }
    return rows.map((row) => ({
        id: Number(row.id),
        versionNo: Number(row.versionNo),
        status: row.status,
        draftedByName: row.draftedByName ?? 'Chưa có thông tin',
        issuedByName: row.issuedByName,
        issuedAt: row.issuedAt?.toISOString() ?? null,
        supersededAt: supersededAtByVersion.get(String(row.id)) ?? null,
        taskCount: taskCountByVersion.get(String(row.id)) ?? 0,
        changeNote: row.changeNote,
        returnReason: row.returnReason,
    }));
};
