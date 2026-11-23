import {
  CHECKLIST_GROUP_LABEL,
  CHECKLIST_RESULT_LABEL,
  CONCLUSION_LABEL,
  EXCEPTION_STATUSES,
  TASK_STATUS_LABEL,
  type Blocker,
  type TaskStatus,
} from '@vinacon/shared';
import { sql } from 'kysely';
import { db } from '../db/kysely';
import type { Trx } from '../db/withAction';

interface StartBlockerRow {
  kind: string;
  ref_id: string;
  description: string;
}

type BlockerExecutor = typeof db | Trx;

export async function loadTaskStartBlockers(executor: BlockerExecutor, taskId: number): Promise<Blocker[]> {
  const rows = (await sql<StartBlockerRow>`
    SELECT kind, ref_id, description
    FROM start_blockers(${taskId}::bigint)
    ORDER BY kind, ref_id
  `.execute(executor)).rows;
  const checklistIds = rows.filter((row) => row.kind === 'CHECKLIST').map((row) => row.ref_id);
  const predecessorIds = rows.filter((row) => row.kind === 'PREDECESSOR').map((row) => row.ref_id);
  const pointIds = rows.filter((row) => row.kind === 'BEFORE_POINT').map((row) => row.ref_id);

  const [checklistItems, predecessors, points] = await Promise.all([
    checklistIds.length === 0 ? Promise.resolve([]) : executor.selectFrom('checklist_item')
      .select(['id', 'item_group as group', 'content'])
      .where('id', 'in', checklistIds)
      .execute(),
    predecessorIds.length === 0 ? Promise.resolve([]) : executor.selectFrom('task')
      .select(['id', 'code', 'name', 'status'])
      .where('id', 'in', predecessorIds)
      .execute(),
    pointIds.length === 0 ? Promise.resolve([]) : executor.selectFrom('inspection_point')
      .select(['id', 'name'])
      .where('id', 'in', pointIds)
      .execute(),
  ]);
  const pendingExceptionItems = rows.length === 0 ? [] : await executor.selectFrom('start_exception as exception')
    .innerJoin('start_exception_item as item', 'item.exception_id', 'exception.id')
    .select(['item.checklist_item_id as checklistItemId', 'item.predecessor_task_id as predecessorTaskId'])
    .where('exception.task_id', '=', String(taskId))
    .where('exception.status', '=', EXCEPTION_STATUSES[0])
    .execute();
  const pendingChecklistIds = new Set(pendingExceptionItems.flatMap((item) => item.checklistItemId === null ? [] : [String(item.checklistItemId)]));
  const pendingPredecessorIds = new Set(pendingExceptionItems.flatMap((item) => item.predecessorTaskId === null ? [] : [String(item.predecessorTaskId)]));
  const checklistById = new Map(checklistItems.map((item) => [String(item.id), item]));
  const predecessorById = new Map(predecessors.map((item) => [String(item.id), item]));
  const pointById = new Map(points.map((point) => [String(point.id), point]));

  return rows.map((row): Blocker => {
    const refId = Number(row.ref_id);
    if (row.kind === 'CHECKLIST') {
      const item = checklistById.get(row.ref_id);
      return {
        kind: row.kind,
        refId,
        description: item && pendingChecklistIds.has(row.ref_id)
          ? `Mục '${item.content}' đang chờ Quản lý dự án duyệt ngoại lệ.`
          : item
            ? `${CHECKLIST_GROUP_LABEL[item.group as keyof typeof CHECKLIST_GROUP_LABEL]} – ${item.content}: ${CHECKLIST_RESULT_LABEL.NOT_PASS}`
            : row.description,
        todo: 'Rà lại điều kiện hoặc xin ngoại lệ (trừ mục an toàn)',
        screen: 'MH-M03',
      };
    }
    if (row.kind === 'PREDECESSOR') {
      const predecessor = predecessorById.get(row.ref_id);
      return {
        kind: row.kind,
        refId,
        description: predecessor && pendingPredecessorIds.has(row.ref_id)
          ? `Việc tiền nhiệm '${predecessor.code} ${predecessor.name}' đang chờ Quản lý dự án duyệt ngoại lệ.`
          : predecessor
            ? `Việc tiền nhiệm – ${predecessor.code} ${predecessor.name}: ${TASK_STATUS_LABEL[predecessor.status as TaskStatus]}`
            : row.description,
        todo: 'Chờ việc tiền nhiệm Hoàn tất, hoặc xin ngoại lệ khi việc đó đã Thi công xong',
        screen: 'MH-M02',
      };
    }
    if (row.kind === 'BEFORE_POINT') {
      const point = pointById.get(row.ref_id);
      return {
        kind: row.kind,
        refId,
        description: `Mốc kiểm trước thi công – ${point?.name ?? row.description}: chưa có kết quả ${CONCLUSION_LABEL.PASS}`,
        todo: 'Yêu cầu QC kiểm mốc',
        screen: 'MH-M03',
      };
    }
    return { kind: row.kind, refId, description: row.description };
  });
}
