import { CHECKLIST_RESULTS, type CommandResult } from '@vinacon/shared';
import { sql } from 'kysely';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import type { CommandHandler } from './types';

export const CHECKLIST_SAVE: CommandHandler<'CHECKLIST_SAVE'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);

  await withAction(actionContext(ctx), 'CHECKLIST', async (trx) => {
    const task = await trx.selectFrom('task')
      .select(['id', 'catalog_version_id as versionId'])
      .where('id', '=', String(input.taskId))
      .forUpdate()
      .executeTakeFirst();
    if (!task) throw new ApiError('NOT_FOUND', 'Không tìm thấy Công việc');

    const itemsById = new Map<number, (typeof input.items)[number]>();
    for (const item of input.items) itemsById.set(item.checklistItemId, item);
    const items = [...itemsById.values()];
    const validItems = await trx.selectFrom('checklist_item')
      .select('id')
      .where('version_id', '=', task.versionId)
      .where('id', 'in', items.map((item) => String(item.checklistItemId)))
      .execute();
    if (validItems.length !== items.length) {
      throw new ApiError('RULE', 'Mục checklist không thuộc danh mục của Công việc', { rule: 'FR-22' });
    }

    await trx.insertInto('checklist_result').values(items.map((item) => ({
      task_id: task.id,
      checklist_item_id: String(item.checklistItemId),
      version_id: task.versionId,
      result: item.result,
      note: item.note ?? null,
      recorded_by: String(ctx.accountId),
      recorded_at: sql`now()`,
    }))).onConflict((conflict) => conflict
      .columns(['task_id', 'checklist_item_id'])
      .doUpdateSet((eb) => ({
        result: eb.ref('excluded.result'),
        note: eb.ref('excluded.note'),
        recorded_by: eb.ref('excluded.recorded_by'),
        recorded_at: eb.ref('excluded.recorded_at'),
      })))
      .execute();

    const passedItemIds = items
      .filter((item) => item.result === CHECKLIST_RESULTS[0])
      .map((item) => String(item.checklistItemId));
    if (passedItemIds.length > 0) {
      await trx.updateTable('checklist_result')
        .set({ waived_by_exception_id: null })
        .where('task_id', '=', task.id)
        .where('checklist_item_id', 'in', passedItemIds)
        .where('waived_by_exception_id', 'is not', null)
        .execute();
    }
  });

  return { ok: true, id: input.taskId } satisfies CommandResult;
};
