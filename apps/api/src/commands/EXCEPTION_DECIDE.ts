import { CHECKLIST_RESULTS, EXCEPTION_STATUSES } from '@vinacon/shared';
import { sql } from 'kysely';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { setAction, withAction } from '../db/withAction';
import { notify } from '../services/notify';
import type { CommandHandler } from './types';

export const EXCEPTION_DECIDE: CommandHandler<'EXCEPTION_DECIDE'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  const note = input.note?.trim() || null;
  if (!input.approve && !note) {
    throw new ApiError('VALIDATION', 'Không duyệt phải ghi ý kiến', { fields: { note: 'Nhập ý kiến khi Không duyệt.' } });
  }

  await withAction(actionContext(ctx), 'APPROVE_EXCEPTION', async (trx) => {
    const exception = await trx.selectFrom('start_exception')
      .innerJoin('task as task', 'task.id', 'start_exception.task_id')
      .select(['start_exception.id as id', 'start_exception.task_id as taskId', 'start_exception.requested_by as requestedBy', 'start_exception.status as status', 'task.catalog_version_id as versionId'])
      .where('start_exception.id', '=', String(input.exceptionId))
      .forUpdate()
      .executeTakeFirst();
    if (!exception) throw new ApiError('NOT_FOUND', 'Không tìm thấy yêu cầu ngoại lệ');
      if (exception.status !== EXCEPTION_STATUSES[0]) {
      throw new ApiError('RULE', 'Chỉ quyết định ngoại lệ đang Chờ duyệt', { rule: 'FR-24' });
    }

    await setAction(trx, 'APPROVE_EXCEPTION', note);
    await trx.updateTable('start_exception').set({
        status: input.approve ? EXCEPTION_STATUSES[1] : EXCEPTION_STATUSES[2],
      decided_by: String(ctx.accountId),
      decided_at: sql<Date>`now()`,
      decision_note: note,
    }).where('id', '=', exception.id).execute();

    if (input.approve) {
      const checklistItems = await trx.selectFrom('start_exception_item')
        .select('checklist_item_id as checklistItemId')
        .where('exception_id', '=', exception.id)
        .where('checklist_item_id', 'is not', null)
        .execute();
      for (const item of checklistItems) {
        if (!item.checklistItemId) continue;
        const checklistResult = await trx.selectFrom('checklist_result')
          .select('result')
          .where('task_id', '=', exception.taskId)
          .where('checklist_item_id', '=', item.checklistItemId)
          .forUpdate()
          .executeTakeFirst();
        if (checklistResult?.result === CHECKLIST_RESULTS[0]) continue;
        await trx.insertInto('checklist_result').values({
          task_id: exception.taskId,
          checklist_item_id: item.checklistItemId,
          version_id: exception.versionId,
            result: CHECKLIST_RESULTS[1],
          waived_by_exception_id: exception.id,
        }).onConflict((conflict) => conflict.columns(['task_id', 'checklist_item_id']).doUpdateSet({
          waived_by_exception_id: exception.id,
        })).execute();
      }
    }

    await notify(trx, 'EXCEPTION_DECIDED', { exceptionId: Number(exception.id) });
  }, { reason: note });

  return { ok: true, id: input.exceptionId };
};
