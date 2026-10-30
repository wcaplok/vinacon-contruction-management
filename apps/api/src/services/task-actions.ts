import type { Trx } from '../db/withAction';

interface DoneReportHistory {
  taskId: string;
  action: string;
  changedAt: Date;
}

export async function loadWithdrawDoneAllowed(
  executor: Pick<Trx, 'selectFrom'>,
  taskIds: readonly string[],
): Promise<Set<string>> {
  if (taskIds.length === 0) return new Set();

  const histories = await executor.selectFrom('task_status_history')
    .select(['task_id as taskId', 'action', 'changed_at as changedAt'])
    .where('task_id', 'in', [...taskIds])
    .where('to_status', '=', 'CONSTRUCTION_DONE')
    .where('action', 'in', ['REPORT_DONE', 'REPORT_FIXED', 'REOPEN'])
    .orderBy('id', 'desc')
    .execute();
  const latestByTask = new Map<string, DoneReportHistory>();
  for (const history of histories) {
    const taskId = String(history.taskId);
    if (!latestByTask.has(taskId)) {
      latestByTask.set(taskId, {
        taskId,
        action: history.action,
        changedAt: history.changedAt,
      });
    }
  }

  const reportable = [...latestByTask.values()].filter((history) => history.action !== 'REOPEN');
  if (reportable.length === 0) return new Set();

  const inspections = await executor.selectFrom('inspection as inspection')
    .select('inspection.task_id as taskId')
    .where((eb) => eb.or(reportable.map((history) => eb.and([
      eb('inspection.task_id', '=', history.taskId),
      eb('inspection.received_at', '>', history.changedAt),
    ]))))
    .execute();
  const inspectedTaskIds = new Set(inspections.map((inspection) => String(inspection.taskId)));
  return new Set(reportable.map((history) => history.taskId).filter((taskId) => !inspectedTaskIds.has(taskId)));
}
