import { sql, type Transaction } from 'kysely';
import type { Role } from '@vinacon/shared';
import { db } from './kysely';
import type { DB } from './types';
import { ApiError, mapDbError } from './errors';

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
      return await db.transaction().execute(async (trx) => {
        await sql`
          SELECT vinacon.set_app_context(
            ${ctx.accountId}, ${ctx.actingRole}, ${action}, ${opts.reason ?? null},
            ${opts.deviceTime ?? null}::timestamptz, ${opts.clientUuid ?? null}::uuid
          )
        `.execute(trx);
        return fn(trx);
      });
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
