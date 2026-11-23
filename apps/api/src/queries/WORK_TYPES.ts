import type { QueryHandler } from './types';
import { ApiError } from '../db/errors';
import { db } from '../db/kysely';

export const WORK_TYPES: QueryHandler<'WORK_TYPES'> = async (_ctx, params) => {
  const project = await db
    .selectFrom('project')
    .select('id')
    .where('id', '=', String(params.projectId))
    .executeTakeFirst();
  if (!project) throw new ApiError('NOT_FOUND', 'Không tìm thấy dự án');

  let typesQuery = db
    .selectFrom('work_type as workType')
    .leftJoin('catalog_version as effective', (join) =>
      join.onRef('effective.work_type_id', '=', 'workType.id').on('effective.status', '=', 'EFFECTIVE'),
    )
    .select([
      'workType.id as id',
      'workType.code as code',
      'workType.name as name',
        'workType.description as description',
      'workType.trade_id as tradeId',
      'workType.is_active as isActive',
        'effective.id as effectiveVersionId',
        'effective.version_no as effectiveVersionNo',
    ])
    .where('workType.project_id', '=', project.id)
    .$if(params.onlyUsable, (query) => query.orderBy('workType.code'))
    .$if(!params.onlyUsable, (query) => query.orderBy('workType.created_at', 'desc').orderBy('workType.id', 'desc'));
  if (params.onlyUsable) {
    typesQuery = typesQuery.where('workType.is_active', '=', true).where('effective.id', 'is not', null);
  }
  const types = await typesQuery.execute();
  if (types.length === 0) return [];

  const workTypeIds = types.map((item) => item.id);
  const tasks = await db
    .selectFrom('task')
    .select(['work_type_id as workTypeId', (eb) => eb.fn.count('id').as('taskCount')])
    .where('work_type_id', 'in', workTypeIds)
    .groupBy('work_type_id')
    .execute();
  const taskCounts = new Map(tasks.map((item) => [String(item.workTypeId), Number(item.taskCount)]));

  const openVersions = await db
    .selectFrom('catalog_version')
      .select(['work_type_id as workTypeId', 'id', 'status', 'version_no as versionNo'])
    .where('work_type_id', 'in', workTypeIds)
    .where('status', 'in', ['DRAFT', 'PENDING'])
    .orderBy('version_no', 'desc')
    .orderBy('id', 'desc')
    .execute();
    const openVersionByWorkType = new Map<string, { id: number; status: string; versionNo: number }>();
  for (const version of openVersions) {
    const key = String(version.workTypeId);
    if (!openVersionByWorkType.has(key)) {
        openVersionByWorkType.set(key, { id: Number(version.id), status: version.status, versionNo: Number(version.versionNo) });
    }
  }

  const submittedVersions = await db
    .selectFrom('catalog_version')
    .select('work_type_id as workTypeId')
    .where('work_type_id', 'in', workTypeIds)
    .where('status', '!=', 'DRAFT')
    .execute();
  const hasSubmittedVersion = new Set(submittedVersions.map((version) => String(version.workTypeId)));

  return types.map((item) => {
    const key = String(item.id);
    const taskCount = taskCounts.get(key) ?? 0;
    return {
      id: Number(item.id),
      code: item.code,
      name: item.name,
        description: item.description,
      tradeId: item.tradeId === null ? null : Number(item.tradeId),
      isActive: item.isActive,
      effectiveVersionId: item.effectiveVersionId === null ? null : Number(item.effectiveVersionId),
        effectiveVersionNo: item.effectiveVersionNo === null ? null : Number(item.effectiveVersionNo),
      openVersion: openVersionByWorkType.get(key) ?? null,
      taskCount,
      canDelete: taskCount === 0 && !hasSubmittedVersion.has(key),
    };
  });
};
