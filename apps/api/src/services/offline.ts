import type { CommandCode, CommandParsed, CommandResult } from '@vinacon/shared';
import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
import { withAction, type Trx } from '../db/withAction';
import type { RequestCtx } from '../authz/context';

export type OfflineCommandCode = Extract<CommandCode,
  'PROGRESS_UPDATE' | 'TASK_REPORT_DONE' | 'TASK_REPORT_FIXED' | 'ISSUE_CREATE' | 'INSPECTION_RECORD'>;

export type OfflineDecision = { ok: true } | { ok: false; reason: string };

export interface OfflineSteps<C extends OfflineCommandCode> {
  action: string;
  duplicateConstraint: string;
  isDuplicate(trx: Trx): Promise<number | null>;
  findDuplicate(): Promise<number | null>;
  canApply(trx: Trx): Promise<OfflineDecision>;
  store(trx: Trx, applied: boolean): Promise<number>;
  apply(trx: Trx, id: number): Promise<void>;
  notApplied(trx: Trx, id: number, reason: string): Promise<void>;
  input: CommandParsed<C>;
}

export async function runOffline<C extends OfflineCommandCode>(
  ctx: RequestCtx,
  code: C,
  steps: OfflineSteps<C>,
): Promise<CommandResult> {
  try {
    return await withAction(
      { accountId: ctx.accountId, actingRole: ctx.actingRole ?? 'SYSTEM' },
      steps.action,
      async (trx) => {
        const duplicateId = await steps.isDuplicate(trx);
        if (duplicateId !== null) return { ok: true, id: duplicateId, duplicate: true };

        const decision = ctx.lockedSync
          ? { ok: false as const, reason: 'Tài khoản đã khóa; dữ liệu ghi trước lúc khóa được lưu nhưng không áp dụng' }
          : await steps.canApply(trx);
        const id = await steps.store(trx, decision.ok);
        if (decision.ok) await steps.apply(trx, id);
        else await steps.notApplied(trx, id, decision.reason);
        return {
          ok: true,
          id,
          applied: decision.ok ? 'APPLIED' : 'NOT_APPLIED',
          ...(!decision.ok ? { notAppliedReason: decision.reason } : {}),
        };
      },
      { deviceTime: steps.input.deviceTime, clientUuid: steps.input.clientUuid },
    );
  } catch (error) {
    if (error instanceof ApiError && error.code === 'CONFLICT' && error.rule === steps.duplicateConstraint) {
      const duplicateId = await steps.findDuplicate();
      if (duplicateId !== null) return { ok: true, id: duplicateId, duplicate: true };
    }
    throw error;
  }
}
