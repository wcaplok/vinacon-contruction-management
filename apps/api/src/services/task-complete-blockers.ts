import type { Blocker, Channel, IssueStatus } from '@vinacon/shared';
import { ISSUE_STATUS_LABEL } from '@vinacon/shared';
import { sql, type Kysely } from 'kysely';
import type { Trx } from '../db/withAction';
import type { DB } from '../db/types';

interface CompleteBlockerRow {
  kind: string;
  refId: string | number | null;
  description: string;
}

type CompleteBlockerExecutor = Kysely<DB> | Trx;

export async function loadTaskCompleteBlockers(
  executor: CompleteBlockerExecutor,
  taskId: number,
  accountId: number,
  channel: Channel,
): Promise<Blocker[]> {
  const result = await sql<CompleteBlockerRow>`
    SELECT kind, ref_id AS "refId", description
    FROM complete_blockers(${taskId}::bigint, ${accountId}::bigint)
  `.execute(executor);
  const rows = result.rows;
  const issueIds = rows.flatMap((row) => row.kind === 'OPEN_ISSUE' && row.refId !== null ? [String(row.refId)] : []);
  const issueRows = issueIds.length === 0
    ? []
    : await executor.selectFrom('issue')
      .select(['id', 'status'])
      .where('id', 'in', issueIds)
      .execute();
  const issueStatusById = new Map(issueRows.map((issue) => [String(issue.id), issue.status]));

  return rows.map((row): Blocker => {
    const refId = row.refId === null ? null : Number(row.refId);
    if (row.kind === 'OPEN_ISSUE') {
      const status = refId === null ? undefined : issueStatusById.get(String(refId));
      const statusLabel = status === undefined ? '' : ` (${ISSUE_STATUS_LABEL[status as IssueStatus]})`;
      return {
        kind: row.kind,
        refId,
        description: `${row.description}${statusLabel}`,
        todo: 'Xử lý và đóng vướng mắc',
        screen: channel === 'WEB' ? 'MH-W19' : 'MH-M10',
      };
    }
    if (row.kind === 'SUPPLEMENTARY_REQUEST') {
      return { kind: row.kind, refId, description: row.description, todo: 'Chờ QC ghi kết quả' };
    }
    if (row.kind === 'SELF_CONFIRM') {
      return { kind: row.kind, refId, description: row.description, todo: 'Điều phối viên khác xác nhận' };
    }
    return { kind: row.kind, refId, description: row.description };
  });
}
