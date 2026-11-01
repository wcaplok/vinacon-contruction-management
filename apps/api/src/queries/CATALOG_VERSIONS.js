import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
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
        .orderBy('version.version_no')
        .execute();
    return rows.map((row) => ({
        id: Number(row.id),
        versionNo: Number(row.versionNo),
        status: row.status,
        draftedByName: row.draftedByName ?? 'Chưa có thông tin',
        issuedByName: row.issuedByName,
        issuedAt: row.issuedAt?.toISOString() ?? null,
        changeNote: row.changeNote,
        returnReason: row.returnReason,
    }));
};
