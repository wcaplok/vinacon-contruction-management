import type { CommandResult } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import type { CommandHandler } from './types';

export const TASK_UPDATE_DRAFT: CommandHandler<'TASK_UPDATE_DRAFT'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  const taskId = await withAction(actionContext(ctx), 'TASK_UPDATE_DRAFT', async (trx) => {
    const current = await trx
      .selectFrom('task')
      .select(['id', 'project_id as projectId', 'work_type_id as workTypeId', 'catalog_version_id as catalogVersionId', 'planned_quantity as plannedQuantity', 'unit'])
      .where('id', '=', String(input.taskId))
      .forUpdate()
      .executeTakeFirst();
    if (!current) throw new ApiError('NOT_FOUND', 'Không tìm thấy Công việc');

    if (input.plannedQuantity !== undefined || input.unit !== undefined) {
      const nextQuantity = input.plannedQuantity === undefined ? current.plannedQuantity : String(input.plannedQuantity);
      const nextUnit = input.unit === undefined ? current.unit : input.unit;
      if ((nextQuantity === null) !== (nextUnit === null)) {
        throw new ApiError('VALIDATION', nextQuantity === null
          ? 'Chỉ chọn đơn vị khi có khối lượng dự kiến.'
          : 'Chọn đơn vị khi đã nhập khối lượng dự kiến.', { fields: { unit: 'Khối lượng và đơn vị phải cùng được khai báo.' } });
      }
    }

    const workTypeId = input.workTypeId ?? Number(current.workTypeId);
    let catalogVersionId = current.catalogVersionId;
    if (input.workTypeId !== undefined && input.workTypeId !== Number(current.workTypeId)) {
      const effectiveVersion = await trx
        .selectFrom('catalog_version as version')
        .innerJoin('work_type as workType', 'workType.id', 'version.work_type_id')
        .select('version.id')
        .where('version.work_type_id', '=', String(workTypeId))
        .where('workType.project_id', '=', current.projectId)
        .where('version.status', '=', 'EFFECTIVE')
        .executeTakeFirst();
      if (!effectiveVersion) {
        throw new ApiError('RULE', 'Công việc phải gắn phiên bản danh mục đang Hiệu lực', { rule: 'RL-06' });
      }
      catalogVersionId = effectiveVersion.id;
    }

    const changes = {
      area_id: input.areaId === undefined ? undefined : String(input.areaId),
      work_type_id: input.workTypeId === undefined ? undefined : String(workTypeId),
      catalog_version_id: input.workTypeId === undefined ? undefined : catalogVersionId,
      name: input.name === undefined ? undefined : input.name.trim(),
      description: input.description === undefined ? undefined : input.description.trim() || null,
      planned_start_date: input.plannedStartDate,
      due_date: input.dueDate,
      planned_quantity: input.plannedQuantity === undefined ? undefined : String(input.plannedQuantity),
      unit: input.unit === undefined ? undefined : input.unit.trim() || null,
      technical_requirements: input.technicalRequirements === undefined ? undefined : input.technicalRequirements.trim() || null,
      reference_documents: input.referenceDocuments === undefined ? undefined : input.referenceDocuments.trim() || null,
    };
    if (Object.values(changes).every((value) => value === undefined)) return Number(current.id);

    await trx.updateTable('task').set(changes).where('id', '=', current.id).execute();
    return Number(current.id);
  });
  return { ok: true, id: taskId } satisfies CommandResult;
};
