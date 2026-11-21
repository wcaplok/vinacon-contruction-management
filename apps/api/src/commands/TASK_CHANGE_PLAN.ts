import type { CommandResult } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import { notify } from '../services/notify';
import type { CommandHandler } from './types';

export const TASK_CHANGE_PLAN: CommandHandler<'TASK_CHANGE_PLAN'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  const taskId = await withAction(actionContext(ctx), 'TASK_CHANGE_PLAN', async (trx) => {
    const task = await trx.selectFrom('task')
      .select(['id', 'planned_start_date as plannedStartDate', 'due_date as dueDate', 'planned_quantity as plannedQuantity', 'unit'])
      .where('id', '=', String(input.taskId))
      .forUpdate()
      .executeTakeFirst();
    if (!task) throw new ApiError('NOT_FOUND', 'Không tìm thấy Công việc');

    const assignment = await trx.selectFrom('crew_assignment')
      .select('id')
      .where('task_id', '=', task.id)
      .executeTakeFirst();
    if (!assignment) {
      throw new ApiError('RULE', 'Công việc chưa từng giao cho Tổ; hãy dùng chức năng Sửa Công việc.', { rule: 'FR-34' });
    }

    if (input.plannedQuantity !== undefined || input.unit !== undefined) {
      const nextQuantity = input.plannedQuantity === undefined ? task.plannedQuantity : String(input.plannedQuantity);
      const nextUnit = input.unit === undefined ? task.unit : input.unit;
      if ((nextQuantity === null) !== (nextUnit === null)) {
        throw new ApiError('VALIDATION', nextQuantity === null
          ? 'Chỉ chọn đơn vị khi có khối lượng dự kiến.'
          : 'Chọn đơn vị khi đã nhập khối lượng dự kiến.', { fields: { unit: 'Khối lượng và đơn vị phải cùng được khai báo.' } });
      }
    }

    if (input.unit !== undefined && input.unit !== task.unit) {
      const progressUpdate = await trx.selectFrom('progress_update')
        .select('id')
        .where('task_id', '=', task.id)
        .executeTakeFirst();
      if (progressUpdate) {
        throw new ApiError('RULE', 'Không thể đổi đơn vị sau khi Tổ đã cập nhật tiến độ.', { rule: 'FR-34' });
      }
    }

    const nextStart = input.plannedStartDate ?? formatDate(task.plannedStartDate);
    const nextDue = input.dueDate ?? formatDate(task.dueDate);
    if (nextDue < nextStart) {
      throw new ApiError('VALIDATION', 'Hạn không được trước ngày bắt đầu dự kiến.', {
        fields: { dueDate: 'Hạn không được trước ngày bắt đầu dự kiến.' },
      });
    }

    const changes = {
      name: input.name === undefined ? undefined : input.name.trim(),
      description: input.description === undefined ? undefined : input.description.trim() || null,
      planned_start_date: input.plannedStartDate,
      due_date: input.dueDate,
      planned_quantity: input.plannedQuantity === undefined ? undefined : String(input.plannedQuantity),
      unit: input.unit === undefined ? undefined : input.unit.trim() || null,
      technical_requirements: input.technicalRequirements === undefined ? undefined : input.technicalRequirements.trim() || null,
      reference_documents: input.referenceDocuments === undefined ? undefined : input.referenceDocuments.trim() || null,
    };
    if (Object.values(changes).every((value) => value === undefined)) return Number(task.id);

    await trx.updateTable('task').set(changes).where('id', '=', task.id).execute();
    await notify(trx, 'TASK_PLAN_CHANGED', { taskId: Number(task.id), reason: input.reason.trim() });
    return Number(task.id);
  }, { reason: input.reason.trim() });

  return { ok: true, id: taskId } satisfies CommandResult;
};

function formatDate(value: Date | string): string {
  return value instanceof Date
    ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(value)
    : value.slice(0, 10);
}
