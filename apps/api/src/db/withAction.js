import { sql } from 'kysely';
import { db } from './kysely';
import { ApiError, mapDbError } from './errors';
import { collectQueryChanges, publishQueryChanges } from '../services/query-changes';
export async function withAction(ctx, action, fn, opts = {}) {
    for (let attempt = 0;; attempt += 1) {
        try {
            let changes;
            // Thu cả giao dịch bắt đầu trước lúc thiết bị mở SSE để không bỏ lỡ COMMIT đầu tiên.
            const capture = !action.startsWith('SESSION_');
            const result = await db.transaction().execute(async (trx) => {
                const context = await sql `
          SELECT vinacon.set_app_context(
            ${ctx.accountId}, ${ctx.actingRole}, ${action}, ${opts.reason ?? null},
            ${opts.deviceTime ?? null}::timestamptz, ${opts.clientUuid ?? null}::uuid
          ), ${capture ? sql `(SELECT coalesce(max(id), 0)::text FROM vinacon.audit_log)` : sql `NULL::text`} AS "auditStart",
          ${capture ? sql `(SELECT coalesce(max(id), 0)::text FROM vinacon.notification)` : sql `NULL::text`} AS "notificationStart"
        `.execute(trx);
                const value = await fn(trx);
                const auditStart = context.rows[0]?.auditStart;
                const notificationStart = context.rows[0]?.notificationStart;
                if (auditStart != null && notificationStart != null)
                    changes = await collectQueryChanges(trx, auditStart, notificationStart);
                return value;
            });
            // execute chỉ trả về sau COMMIT; rollback và các lần thử lại không phát tín hiệu.
            if (changes)
                publishQueryChanges(changes);
            return result;
        }
        catch (error) {
            const pgError = error;
            if ((pgError.code === '40001' || pgError.code === '40P01') && attempt < 2)
                continue;
            if (pgError.code === '40001' || pgError.code === '40P01') {
                throw new ApiError('CONFLICT', 'Dữ liệu vừa thay đổi, thử lại');
            }
            throw mapDbError(error);
        }
    }
}
export function setAction(trx, action, reason, inspectionId) {
    return sql `SELECT vinacon.set_app_action(${action}, ${reason ?? null}, ${inspectionId ?? null})`.execute(trx);
}
