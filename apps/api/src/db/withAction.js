import { sql } from 'kysely';
import { db } from './kysely';
import { ApiError, mapDbError } from './errors';
export async function withAction(ctx, action, fn, opts = {}) {
    for (let attempt = 0;; attempt += 1) {
        try {
            return await db.transaction().execute(async (trx) => {
                await sql `
          SELECT vinacon.set_app_context(
            ${ctx.accountId}, ${ctx.actingRole}, ${action}, ${opts.reason ?? null},
            ${opts.deviceTime ?? null}::timestamptz, ${opts.clientUuid ?? null}::uuid
          )
        `.execute(trx);
                return fn(trx);
            });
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
