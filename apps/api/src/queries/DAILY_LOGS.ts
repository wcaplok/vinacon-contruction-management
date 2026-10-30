import { sql } from 'kysely';
import { db } from '../db/kysely';
import type { QueryHandler } from './types';

export const DAILY_LOGS: QueryHandler<'DAILY_LOGS'> = async (_ctx, params) => {
  let query = db.selectFrom('daily_log as log')
    .innerJoin('task as task', 'task.id', 'log.task_id')
    .innerJoin('area as area', 'area.id', 'task.area_id')
    .innerJoin('account as recorder', 'recorder.id', 'log.recorded_by')
    .leftJoin('progress_update as progress', 'progress.id', 'log.progress_update_id')
    .select([
      'log.id as id',
      'task.code as taskCode',
      'log.log_date as logDate',
      'log.content as content',
      'log.worker_count as workerCount',
      'recorder.full_name as recordedByName',
      'log.recorded_at as recordedAt',
      'log.received_at as receivedAt',
      'log.corrects_log_id as correctsLogId',
    ])
    .where('task.project_id', '=', String(params.projectId))
    .where('log.log_date', '=', sql<Date>`${params.date}::date`)
    .where(sql<boolean>`("log"."progress_update_id" IS NULL OR "progress"."is_applied" = true)`);
  if (params.areaId !== undefined) query = query.where('task.area_id', '=', String(params.areaId));

  const rows = await query
    .orderBy('log.recorded_at', 'desc')
    .orderBy('log.id', 'desc')
    .execute();

  return rows.map((row) => ({
    id: Number(row.id),
    taskCode: row.taskCode,
    logDate: formatDate(row.logDate),
    content: row.content,
    workerCount: row.workerCount === null ? null : Number(row.workerCount),
    recordedByName: row.recordedByName,
    recordedAt: formatDateTime(row.recordedAt),
    receivedAt: formatDateTime(row.receivedAt),
    correctsLogId: row.correctsLogId === null ? null : Number(row.correctsLogId),
  }));
};

function formatDate(value: Date | string): string {
  return value instanceof Date
    ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(value)
    : value.slice(0, 10);
}

function formatDateTime(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}
