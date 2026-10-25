import type { CommandResult } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { withAction } from '../db/withAction';
import type { CommandHandler } from './types';

export const PROJECT_CREATE: CommandHandler<'PROJECT_CREATE'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  const projectId = await withAction(actionContext(ctx), 'PROJECT_CREATE', async (trx) => {
    const project = await trx.insertInto('project').values({
      code: input.code.trim(),
      name: input.name.trim(),
      created_by: String(ctx.accountId),
    }).returning('id').executeTakeFirstOrThrow();
    await trx.insertInto('project_member').values({
      project_id: project.id,
      account_id: String(input.managerAccountId),
      role: 'PROJECT_MANAGER',
    }).execute();
    return Number(project.id);
  });
  return { ok: true, id: projectId } satisfies CommandResult;
};
