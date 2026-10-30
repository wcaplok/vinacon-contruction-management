import type { CommandResult } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import type { CommandHandler } from './types';

export const PROJECT_CREW_ADD: CommandHandler<'PROJECT_CREW_ADD'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  const projectCrewId = await withAction(actionContext(ctx), 'PROJECT_CREW_ADD', async (trx) => {
    const project = await trx
      .selectFrom('project')
      .select(['id', 'status'])
      .where('id', '=', String(input.projectId))
      .forUpdate()
      .executeTakeFirst();
    if (!project) throw new ApiError('NOT_FOUND', 'Không tìm thấy dự án');
    if (project.status === 'CLOSED') {
      throw new ApiError('RULE', 'Dự án Đã kết thúc chỉ còn để xem và tra cứu; mở lại dự án trước', { rule: 'FR-09' });
    }

    const crew = await trx
      .selectFrom('crew')
      .select(['id', 'status'])
      .where('id', '=', String(input.crewId))
      .executeTakeFirst();
    if (!crew) throw new ApiError('NOT_FOUND', 'Không tìm thấy Tổ');
    if (crew.status !== 'ACTIVE') {
      throw new ApiError('RULE', 'Chỉ chọn được Tổ đang Hoạt động', { rule: 'FR-12' });
    }

    const insertValues: {
      project_id: string;
      crew_id: string;
      joined_on?: string;
    } = {
      project_id: String(project.id),
      crew_id: String(crew.id),
    };
    if (input.joinedOn !== undefined) {
      insertValues.joined_on = input.joinedOn;
    }

    const row = await trx
      .insertInto('project_crew')
      .values(insertValues)
      .returning('id')
      .executeTakeFirstOrThrow();

    return Number(row.id);
  });

  return { ok: true, id: projectCrewId } satisfies CommandResult;
};
