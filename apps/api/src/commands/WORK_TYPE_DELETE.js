import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
export const WORK_TYPE_DELETE = async (rawCtx, input) => {
    const ctx = requireContext(rawCtx);
    await withAction(actionContext(ctx), 'WORK_TYPE_DELETE', async (trx) => {
        const current = await trx
            .selectFrom('work_type as workType')
            .innerJoin('project', 'project.id', 'workType.project_id')
            .select(['workType.id as workTypeId', 'project.status as projectStatus'])
            .where('workType.id', '=', String(input.workTypeId))
            .forUpdate('workType')
            .executeTakeFirst();
        if (!current)
            throw new ApiError('NOT_FOUND', 'Không tìm thấy Loại công việc');
        if (current.projectStatus === 'CLOSED') {
            throw new ApiError('RULE', 'Dự án Đã kết thúc chỉ còn để xem và tra cứu; mở lại dự án trước', { rule: 'FR-09' });
        }
        const task = await trx
            .selectFrom('task')
            .select('id')
            .where('work_type_id', '=', current.workTypeId)
            .limit(1)
            .executeTakeFirst();
        const submittedVersion = await trx
            .selectFrom('catalog_version')
            .select('id')
            .where('work_type_id', '=', current.workTypeId)
            .where('status', '!=', 'DRAFT')
            .limit(1)
            .executeTakeFirst();
        if (task || submittedVersion) {
            throw new ApiError('RULE', 'Loại công việc đã có Công việc hoặc có phiên bản danh mục đã gửi/ban hành; không xóa được, vui lòng sử dụng chức năng Ngừng dùng.', { rule: 'FR-13' });
        }
        await trx.deleteFrom('catalog_version').where('work_type_id', '=', current.workTypeId).where('status', '=', 'DRAFT').execute();
        await trx.deleteFrom('work_type').where('id', '=', current.workTypeId).execute();
    });
    return { ok: true, id: input.workTypeId };
};
