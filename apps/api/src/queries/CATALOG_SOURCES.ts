import type { QueryHandler } from './types';
import { db } from '../db/kysely';

export const CATALOG_SOURCES: QueryHandler<'CATALOG_SOURCES'> = async (_ctx, params) => {
  const rows = await db
    .selectFrom('work_type as workType')
    .innerJoin('project', 'project.id', 'workType.project_id')
    .innerJoin('catalog_version as version', (join) =>
      join.onRef('version.work_type_id', '=', 'workType.id').on('version.status', '=', 'EFFECTIVE'),
    )
    .select([
      'workType.id as workTypeId',
      'project.code as projectCode',
      'workType.code as code',
      'workType.name as name',
      'version.version_no as effectiveVersionNo',
    ])
    .where('project.id', '!=', String(params.excludeProjectId))
    .orderBy('project.code')
    .orderBy('workType.code')
    .execute();

  return rows.map((row) => ({
    workTypeId: Number(row.workTypeId),
    projectCode: row.projectCode,
    code: row.code,
    name: row.name,
    effectiveVersionNo: Number(row.effectiveVersionNo),
  }));
};
