import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
export const ISSUE_MARK_EXTERNAL = async (rawCtx, input) => {
    const ctx = requireContext(rawCtx);
    return withAction(actionContext(ctx), 'ISSUE_MARK_EXTERNAL', async (trx) => {
        const issue = await trx.selectFrom('issue as issue')
            .innerJoin('inspection as inspection', 'inspection.id', 'issue.inspection_id')
            .select(['issue.id as id', 'inspection.conclusion as conclusion'])
            .where('issue.id', '=', String(input.issueId))
            .executeTakeFirst();
        if (!issue) {
            const exists = await trx.selectFrom('issue').select('id').where('id', '=', String(input.issueId)).executeTakeFirst();
            if (!exists)
                throw new ApiError('NOT_FOUND', 'Không tìm thấy vướng mắc');
            throw new ApiError('RULE', 'Chỉ đánh dấu nguyên nhân ngoài Tổ cho vướng mắc gắn với lần kiểm Không đạt', { rule: 'FR-29' });
        }
        if (issue.conclusion !== 'FAIL') {
            throw new ApiError('RULE', 'Chỉ đánh dấu nguyên nhân ngoài Tổ cho lần kiểm Không đạt', { rule: 'FR-29' });
        }
        await trx.updateTable('issue').set({
            external_cause: input.external,
            external_cause_by: String(ctx.accountId),
            external_cause_at: new Date(),
        }).where('id', '=', String(issue.id)).execute();
        return { ok: true, id: input.issueId };
    });
};
