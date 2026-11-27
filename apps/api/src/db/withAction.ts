import { sql, type Transaction } from 'kysely';
import type { Role } from '@vinacon/shared';
import { db } from './kysely';
import type { DB } from './types';
import { ApiError, mapDbError } from './errors';
import { collectQueryChanges, publishQueryChanges, type QueryChanges } from '../services/query-changes';

export interface ActorCtx {
  accountId: number | null;
  actingRole: Role | 'SYSTEM';
}

export interface ActionOpts {
  reason?: string | null;
  deviceTime?: string | null;
  clientUuid?: string | null;
}

export type Trx = Transaction<DB>;

export async function withAction<T>(
  ctx: ActorCtx,
  action: string,
  fn: (trx: Trx) => Promise<T>,
  opts: ActionOpts = {},
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      let changes: QueryChanges | undefined;
      // Thu cả giao dịch bắt đầu trước lúc thiết bị mở SSE để không bỏ lỡ COMMIT đầu tiên.
      const capture = !action.startsWith('SESSION_');
      const result = await db.transaction().execute(async (trx) => {
        await sql`SELECT set_config('search_path', 'vinacon', true)`.execute(trx);
        const context = await sql<{ auditStart: string | null; notificationStart: string | null }>`
          SELECT vinacon.set_app_context(
            ${ctx.accountId}, ${ctx.actingRole}, ${action}, ${opts.reason ?? null},
            ${opts.deviceTime ?? null}::timestamptz, ${opts.clientUuid ?? null}::uuid
          ), ${capture ? sql`(SELECT coalesce(max(id), 0)::text FROM vinacon.audit_log)` : sql`NULL::text`} AS "auditStart",
          ${capture ? sql`(SELECT coalesce(max(id), 0)::text FROM vinacon.notification)` : sql`NULL::text`} AS "notificationStart"
        `.execute(trx);
        const value = await fn(trx);
        const auditStart = context.rows[0]?.auditStart;
        const notificationStart = context.rows[0]?.notificationStart;
        if (auditStart != null && notificationStart != null) changes = await collectQueryChanges(trx, auditStart, notificationStart);
        return value;
      });
      // execute chỉ trả về sau COMMIT; rollback và các lần thử lại không phát tín hiệu.
      if (changes) publishQueryChanges(changes);
      return result;
    } catch (error) {
      const pgError = error as { code?: string };
      if ((pgError.code === '40001' || pgError.code === '40P01') && attempt < 2) continue;
      if (pgError.code === '40001' || pgError.code === '40P01') {
        throw new ApiError('CONFLICT', 'Dữ liệu vừa thay đổi, thử lại');
      }
      throw mapDbError(error);
    }
  }
}

export function setAction(trx: Trx, action: string, reason?: string | null, inspectionId?: number | null) {
  return sql`SELECT vinacon.set_app_action(${action}, ${reason ?? null}, ${inspectionId ?? null})`.execute(trx);
}
