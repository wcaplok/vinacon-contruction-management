import type { CommandResult } from '@vinacon/shared';
import { sql } from 'kysely';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError, blockersForProjectCrewRemove } from '../db/errors';
import { withAction } from '../db/withAction';
import { reassignForProject } from '../services/issue-handler';
import type { CommandHandler } from './types';

export const PROJECT_CREW_REMOVE: CommandHandler<'PROJECT_CREW_REMOVE'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  let projectId = 0;
  let crewId = 0;

  try {
    await withAction(
      actionContext(ctx),
      'PROJECT_CREW_REMOVE',
      async (trx) => {
        const pc = await trx
          .selectFrom('project_crew as pc')
          .innerJoin('project as p', 'p.id', 'pc.project_id')
          .select([
            'pc.id as id',
            'pc.project_id as projectId',
            'pc.crew_id as crewId',
            'pc.joined_on as joinedOn',
            'pc.left_on as leftOn',
            'p.status as projectStatus',
          ])
          .where('pc.id', '=', String(input.projectCrewId))
          .forUpdate('pc')
          .executeTakeFirst();
        if (!pc) throw new ApiError('NOT_FOUND', 'Không tìm thấy Tổ trong dự án');

        projectId = Number(pc.projectId);
        crewId = Number(pc.crewId);

        if (pc.projectStatus === 'CLOSED') {
          throw new ApiError('RULE', 'Dự án Đã kết thúc chỉ còn để xem và tra cứu; mở lại dự án trước', { rule: 'FR-09' });
        }
        if (pc.leftOn !== null) {
          throw new ApiError('RULE', 'Tổ đã rút khỏi dự án', { rule: 'FR-12' });
        }

        const updateValues: {
          left_on: any;
          leave_reason: string;
        } = {
          left_on: input.leftOn !== undefined ? input.leftOn : sql<Date>`vinacon.vn_today()`,
          leave_reason: input.reason.trim(),
        };

        await trx
          .updateTable('project_crew')
          .set(updateValues)
          .where('id', '=', pc.id)
          .execute();

        await reassignForProject(trx, projectId);
      },
      { reason: input.reason.trim() },
    );
  } catch (error) {
    if (error instanceof ApiError && error.rule === 'FR-12' && error.message.includes('Công việc chưa Hoàn tất')) {
      const blockers = await blockersForProjectCrewRemove(projectId, crewId);
      throw new ApiError('BLOCKED', error.message, { rule: 'FR-12', blockers });
    }
    throw error;
  }

  return { ok: true, id: input.projectCrewId } satisfies CommandResult;
};
