import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
export async function runOffline(ctx, code, steps) {
    try {
        return await withAction({ accountId: ctx.accountId, actingRole: ctx.actingRole ?? 'SYSTEM' }, steps.action, async (trx) => {
            const duplicateId = await steps.isDuplicate(trx);
            if (duplicateId !== null)
                return { ok: true, id: duplicateId, duplicate: true };
            const decision = ctx.lockedSync
                ? { ok: false, reason: 'Tài khoản đã khóa; dữ liệu ghi trước lúc khóa được lưu nhưng không áp dụng' }
                : await steps.canApply(trx);
            const id = await steps.store(trx, decision.ok);
            if (decision.ok)
                await steps.apply(trx, id);
            else
                await steps.notApplied(trx, id, decision.reason);
            return {
                ok: true,
                id,
                applied: decision.ok ? 'APPLIED' : 'NOT_APPLIED',
                ...(!decision.ok ? { notAppliedReason: decision.reason } : {}),
            };
        }, { deviceTime: steps.input.deviceTime, clientUuid: steps.input.clientUuid });
    }
    catch (error) {
        if (error instanceof ApiError && error.code === 'CONFLICT' && error.rule === steps.duplicateConstraint) {
            const duplicateId = await steps.findDuplicate();
            if (duplicateId !== null)
                return { ok: true, id: duplicateId, duplicate: true };
        }
        throw error;
    }
}
