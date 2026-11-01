import { CONCLUSION_LABEL, type TaskStatus } from '@vinacon/shared';
import { sql } from 'kysely';
import { setAction, type Trx } from '../db/withAction';
import { countTrailingInspectionFails } from './inspection-fails';
import { notify } from './notify';

interface HeldInspection {
  id: string;
  pointId: string;
  pointName: string;
  timing: string;
  conclusion: 'PASS' | 'FAIL';
  recordedAt: Date;
  isSupplementary: boolean;
}

export async function applyHeldInspections(trx: Trx, taskId: number, suspendedAt: Date): Promise<void> {
  const task = await trx.selectFrom('task')
    .select(['project_id as projectId', 'status'])
    .where('id', '=', String(taskId))
    .executeTakeFirstOrThrow();
  let status = task.status as TaskStatus;

  const heldInspections = await trx.selectFrom('inspection as inspection')
    .innerJoin('inspection_point as point', 'point.id', 'inspection.inspection_point_id')
    .innerJoin('inspection_request as request', 'request.id', 'inspection.request_id')
    .select([
      'inspection.id as id',
      'inspection.inspection_point_id as pointId',
      'point.name as pointName',
      'point.timing as timing',
      'inspection.conclusion as conclusion',
      'inspection.recorded_at as recordedAt',
      'request.is_supplementary as isSupplementary',
    ])
    .where('inspection.task_id', '=', String(taskId))
    .where('inspection.apply_status', '=', 'HELD')
      .where((eb) => eb.or([
        eb('inspection.recorded_at', '>=', suspendedAt),
        eb('inspection.received_at', '>=', suspendedAt),
      ]))
    .where(sql<boolean>`NOT EXISTS (
      SELECT 1 FROM task_status_history history
      WHERE history.inspection_id = inspection.id
    )`, '=', true)
    .orderBy('inspection.recorded_at')
    .orderBy('inspection.id')
    .execute() as HeldInspection[];

  for (const inspection of heldInspections) {
    const inspectionId = Number(inspection.id);
    await notify(trx, 'INSPECTION_RECORDED', {
      taskId,
      inspectionId,
      pointName: inspection.pointName,
      conclusionLabel: CONCLUSION_LABEL[inspection.conclusion],
    });

    if (inspection.conclusion === 'FAIL') {
      const consecutiveFails = await countConsecutiveFails(trx, taskId, inspection.pointId, inspection.id, inspection.recordedAt);
      const threshold = await trx.selectFrom('project_threshold')
        .select('consecutive_fail_limit as consecutiveFailLimit')
        .where('project_id', '=', String(task.projectId))
        .executeTakeFirstOrThrow();
      if (consecutiveFails >= Number(threshold.consecutiveFailLimit)) {
        await notify(trx, 'CONSECUTIVE_FAIL', {
          taskId,
          pointName: inspection.pointName,
          count: consecutiveFails,
        });
      }
    }

    if (inspection.timing !== 'AFTER') continue;

    if (inspection.conclusion === 'FAIL') {
      const supplementaryCanReopen = inspection.isSupplementary && (status === 'PASSED' || status === 'CREW_REPORTED');
      if (status !== 'CONSTRUCTION_DONE' && !supplementaryCanReopen) continue;
      await setAction(trx, 'INSPECT_FAIL', null, inspectionId);
      await trx.updateTable('task')
        .set({ status: 'REWORK_REQUIRED' })
        .where('id', '=', String(taskId))
        .execute();
      status = 'REWORK_REQUIRED';
      continue;
    }

    if (status !== 'CONSTRUCTION_DONE') continue;
    const blockers = await sql<{ count: number }>`
      SELECT count(*)::int AS count FROM pass_blockers(${taskId}::bigint)
    `.execute(trx);
    if (Number(blockers.rows[0]?.count ?? 0) > 0) continue;

    await setAction(trx, 'INSPECT_PASS', null, inspectionId);
    await trx.updateTable('task')
      .set({ status: 'PASSED' })
      .where('id', '=', String(taskId))
      .execute();
    status = 'PASSED';
    await notify(trx, 'TASK_PASSED', { taskId });
  }
}

async function countConsecutiveFails(
  trx: Trx,
  taskId: number,
  pointId: string,
  inspectionId: string,
  recordedAt: Date,
): Promise<number> {
  const inspections = await trx.selectFrom('inspection')
    .select(['id', 'conclusion'])
    .where('task_id', '=', String(taskId))
    .where('inspection_point_id', '=', pointId)
    .where('apply_status', '!=', 'NOT_APPLIED')
    .where((eb) => eb.or([
      eb('recorded_at', '<', recordedAt),
      eb.and([
        eb('recorded_at', '=', recordedAt),
        eb('id', '<=', inspectionId),
      ]),
    ]))
    .orderBy('recorded_at')
    .orderBy('id')
    .execute();
  return countTrailingInspectionFails(inspections.map((inspection) => inspection.conclusion));
}
