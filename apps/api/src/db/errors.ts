import {
  HTTP_STATUS,
  ISSUE_STATUS_LABEL,
  TASK_STATUS_LABEL,
  parseDbRuleMessage,
  type Blocker,
  type ErrorCode,
  type IssueStatus,
  type TaskStatus,
} from '@vinacon/shared';
import { sql } from 'kysely';
import { db } from './kysely';

export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly rule?: string;
  readonly fields?: Record<string, string>;
  readonly blockers?: Blocker[];

  constructor(code: ErrorCode, message: string, options: { rule?: string; fields?: Record<string, string>; blockers?: Blocker[] } = {}) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = HTTP_STATUS[code];
    this.rule = options.rule;
    this.fields = options.fields;
    this.blockers = options.blockers;
  }
}

interface PgError extends Error {
  code?: string;
  constraint?: string;
}

const constraintMessages: Record<string, string> = {
  uq_account_phone: 'Số điện thoại đã thuộc tài khoản khác',
  ck_account_phone: 'Số điện thoại gồm 9–15 chữ số',
  ck_account_status: 'Trạng thái tài khoản không hợp lệ',
  uq_crew_code: 'Mã đã có, chọn mã khác',
  uq_trade_name: 'Tên nghề đã tồn tại.',
  uq_crew_one_leader: 'Tổ đã có Tổ trưởng hiệu lực',
  ck_crew_status: 'Trạng thái Tổ không hợp lệ',
  ck_crew_member_role: 'Vai trò thành viên Tổ không hợp lệ',
  ck_crew_member_account: 'Tổ trưởng phải gắn với một tài khoản',
  ck_crew_member_dates: 'Đến ngày không được trước từ ngày',
  ck_crew_member_name: 'Họ tên không được để trống',
  uq_project_code: 'Mã đã có, chọn mã khác',
  ck_project_status: 'Trạng thái dự án không hợp lệ',
  ck_project_dates: 'Ngày kết thúc dự kiến không được trước ngày bắt đầu dự kiến',
  ck_threshold_positive: 'Mỗi ngưỡng phải là số nguyên dương',
  uq_member_active: 'Người này đã có vai trò này trong dự án',
  ck_member_role: 'Vai trò thành viên dự án không hợp lệ',
  ck_member_dates: 'Thời điểm kết thúc không được trước thời điểm bắt đầu',
  uq_section_code: 'Mã đã có, chọn mã khác',
  uq_area_code: 'Mã đã có, chọn mã khác',
  uq_area_assignment_active: 'Điều phối viên đã được gán khu vực này',
  ck_aa_dates: 'Thời điểm kết thúc phân công khu vực không được trước thời điểm bắt đầu',
  uq_project_crew_active: 'Tổ đã ở trong dự án',
  uq_work_type_code: 'Mã đã có, chọn mã khác',
  uq_catalog_version_no: 'Phiên bản danh mục đã tồn tại',
  uq_catalog_one_open: 'Loại công việc đã có một bản Nháp hoặc Chờ ban hành',
  uq_catalog_one_effective: 'Loại công việc đã có danh mục Hiệu lực',
  uq_task_code: 'Mã Công việc đã tồn tại',
  uq_ir_open: 'Mốc này đã có yêu cầu kiểm đang chờ',
  uq_assignment_active: 'Công việc đang được giao cho một Tổ',
  uq_review_pending: 'Công việc đã có yêu cầu xem xét đang chờ xét',
  ck_task_dates: 'Hạn hoàn thành không được trước ngày bắt đầu',
  ck_task_quantity: 'Khối lượng dự kiến phải là số dương',
  ck_task_unit: 'Có khối lượng thì phải nhập đơn vị tính',
  ck_catalog_status: 'Trạng thái phiên bản danh mục không hợp lệ',
  ck_catalog_issued: 'Thông tin ban hành danh mục không hợp lệ',
  ck_catalog_version_no: 'Số phiên bản danh mục phải lớn hơn 0',
  ck_checklist_group: 'Nhóm checklist không hợp lệ',
  ck_point_timing: 'Thời điểm kiểm không hợp lệ',
  ck_pc_dates: 'Ngày rút không được trước ngày vào dự án',
  ck_pc_reason: 'Rút Tổ phải ghi lý do',
};

const missingReferenceMessages: Record<string, string> = {
  crew_trade_id_fkey: 'Không tìm thấy nghề',
  crew_member_account_id_fkey: 'Không tìm thấy tài khoản Tổ trưởng',
  project_created_by_fkey: 'Không tìm thấy tài khoản người tạo',
  project_member_project_id_fkey: 'Không tìm thấy dự án',
  project_member_account_id_fkey: 'Không tìm thấy tài khoản',
  project_section_project_id_fkey: 'Không tìm thấy dự án',
  fk_aa_member: 'Không tìm thấy thành viên dự án',
  area_assignment_area_id_fkey: 'Không tìm thấy khu vực trong dự án',
  project_crew_project_id_fkey: 'Không tìm thấy dự án',
  project_crew_crew_id_fkey: 'Không tìm thấy Tổ',
  work_type_trade_id_fkey: 'Không tìm thấy nghề',
  catalog_version_work_type_id_fkey: 'Không tìm thấy Loại công việc',
  catalog_version_drafted_by_fkey: 'Không tìm thấy tài khoản QC soạn danh mục',
  catalog_version_issued_by_fkey: 'Không tìm thấy tài khoản ban hành danh mục',
  checklist_item_version_id_fkey: 'Không tìm thấy phiên bản danh mục',
  inspection_point_version_id_fkey: 'Không tìm thấy phiên bản danh mục',
  inspection_criterion_point_id_fkey: 'Không tìm thấy mốc kiểm',
};

const deleteReferenceMessages: Record<string, string> = {
  fk_area_section: 'Đã có khu vực, không xóa được; dùng Ngừng dùng',
  fk_task_area: 'Đã có Công việc hoặc người phụ trách, không xóa được; dùng Ngừng dùng',
  fk_aa_area: 'Đã có Công việc hoặc người phụ trách, không xóa được; dùng Ngừng dùng',
  fk_task_work_type: 'Đã có Công việc, không xóa được; dùng Ngừng dùng',
};

export function mapDbError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  const pgError = error as PgError;
  const message = typeof pgError.message === 'string' ? pgError.message : '';
  const parsed = parseDbRuleMessage(message);
  if (parsed) return new ApiError('RULE', parsed.text, { rule: parsed.rule });
  if (pgError.constraint === 'ck_pred_self') {
    return new ApiError('RULE', 'Không chọn chính Công việc này làm việc tiền nhiệm', { rule: 'FR-17' });
  }
  if (pgError.constraint === 'fk_pred_predecessor') {
    return new ApiError('RULE', 'Chỉ chọn được Công việc cùng dự án, khác chính nó, chưa Đã hủy', { rule: 'FR-17' });
  }

  if (pgError.code === '23505') {
    const constraint = pgError.constraint ?? 'unique_violation';
    return new ApiError('CONFLICT', constraintMessages[constraint] ?? 'Dữ liệu đã tồn tại', { rule: constraint });
  }
  if (pgError.code === '23514') {
    const constraint = pgError.constraint ?? 'check_violation';
    return new ApiError('VALIDATION', constraintMessages[constraint] ?? 'Dữ liệu nhập không hợp lệ', { rule: constraint });
  }
  if (pgError.code === '23503') {
    const constraint = pgError.constraint ?? 'foreign_key_violation';
    const missingReference = missingReferenceMessages[constraint];
    if (missingReference) return new ApiError('NOT_FOUND', missingReference, { rule: constraint });
    const deleteMessage = deleteReferenceMessages[constraint];
    if (deleteMessage) return new ApiError('RULE', deleteMessage, { rule: constraint });
    return new ApiError('RULE', 'Đối tượng đã được sử dụng, không thể xóa', { rule: constraint });
  }
  if (pgError.code === '42501') {
    return new ApiError('RULE', 'Bản ghi này không sửa, không xóa được', { rule: 'NFR-16' });
  }
  console.error('Lỗi cơ sở dữ liệu:', error);
  return new ApiError('INTERNAL', 'Lỗi máy chủ');
}

export async function blockersForOpenCrewTasks(crewId: number): Promise<Blocker[]> {
  const result = await sql<{ project_id: string | number; project_code: string; project_name: string; open_count: number }>`
    SELECT project_id, project_code, project_name, open_count
    FROM vinacon.crew_open_tasks(${crewId})
  `.execute(db);
  return result.rows.map((row) => ({
    kind: 'OPEN_TASK',
    refId: Number(row.project_id),
    description: `${row.project_code} ${row.project_name}: còn ${row.open_count} Công việc đang mở`,
    todo: 'Hoàn tất, thu hồi hoặc hủy các Công việc còn mở trước khi ngừng hoạt động Tổ',
  }));
}

export async function blockersForProjectCrewRemove(projectId: number, crewId: number): Promise<Blocker[]> {
  const result = await sql<{
    task_id: string | number;
    task_code: string;
    task_name: string;
    status: string;
    suspended_from: string | null;
  }>`
    SELECT task_id, task_code, task_name, status, suspended_from
    FROM vinacon.project_crew_open_tasks(${projectId}, ${crewId})
  `.execute(db);

  return result.rows.map((row) => {
    const effectiveStatus = row.status === 'SUSPENDED' && row.suspended_from ? row.suspended_from : row.status;
    let todo = 'Hoàn tất hoặc Quản lý dự án hủy Công việc.';
    if (['AWAITING_ACCEPTANCE', 'ACCEPTED', 'IN_PROGRESS', 'REWORK_REQUIRED'].includes(effectiveStatus)) {
      todo = 'Điều phối viên thu hồi, đổi Tổ hoặc Quản lý dự án hủy Công việc.';
    } else if (['CONSTRUCTION_DONE', 'PASSED', 'CREW_REPORTED'].includes(effectiveStatus)) {
      todo = 'Không thu hồi được; làm tiếp đến Hoàn tất hoặc Quản lý dự án hủy Công việc.';
    }

    const suspendedSuffix =
      row.status === 'SUSPENDED' && row.suspended_from
        ? ` (trước khi dừng: ${TASK_STATUS_LABEL[row.suspended_from as TaskStatus]})`
        : '';

    return {
      kind: 'OPEN_TASK' as const,
      refId: Number(row.task_id),
      description: `${row.task_code} ${row.task_name}: ${TASK_STATUS_LABEL[row.status as TaskStatus]}${suspendedSuffix}`,
      todo,
      screen: 'MH-W16',
    };
  });
}

export async function blockersForProjectClose(projectId: number): Promise<Blocker[]> {
  const tasks = await db
    .selectFrom('task')
    .select(['id', 'code', 'name', 'status'])
    .where('project_id', '=', String(projectId))
    .where('status', 'not in', ['COMPLETED', 'CANCELLED'])
    .orderBy('code')
    .execute();
  const issues = await db
    .selectFrom('issue as issue')
    .innerJoin('task as task', 'task.id', 'issue.task_id')
    .select([
      'issue.id as id',
      'issue.content as content',
      'issue.status as status',
      'task.code as taskCode',
    ])
    .where('task.project_id', '=', String(projectId))
    .where('issue.status', '<>', 'CLOSED')
    .orderBy('issue.id')
    .execute();

  const todo = 'Hủy Công việc không làm nữa, xử lý và đóng vướng mắc còn mở.';
  return [
    ...tasks.map((task) => ({
      kind: 'OPEN_TASK',
      refId: Number(task.id),
      description: `${task.code} ${task.name}: ${TASK_STATUS_LABEL[task.status as TaskStatus]}`,
      todo,
      screen: 'MH-W16',
    })),
    ...issues.map((issue) => ({
      kind: 'OPEN_ISSUE',
      refId: Number(issue.id),
      description: `Vướng mắc: ${issue.content} (${issue.taskCode}): ${ISSUE_STATUS_LABEL[issue.status as IssueStatus]}`,
      todo,
      screen: 'MH-W19',
    })),
  ];
}

export async function blockersForUncoveredAreas(
  projectId: number,
  candidateAreaIds: number[],
  fallbackMessage: string,
  excludeMemberId?: number,
): Promise<Blocker[]> {
  let uncoveredAreaIds: number[] = [];

  const codeMatch = fallbackMessage.match(/Khu vực (\S+) còn Công việc mở/);
  if (codeMatch && codeMatch[1]) {
    const areaRow = await db
      .selectFrom('area')
      .select('id')
      .where('project_id', '=', String(projectId))
      .where('code', '=', codeMatch[1])
      .executeTakeFirst();
    if (areaRow) {
      uncoveredAreaIds.push(Number(areaRow.id));
    }
  }

  if (uncoveredAreaIds.length === 0 && candidateAreaIds.length > 0) {
    const activeCoordinators = await db
      .selectFrom('area_assignment as aa')
      .innerJoin('project_member as pm', 'pm.id', 'aa.member_id')
      .innerJoin('account as ac', 'ac.id', 'pm.account_id')
      .select('aa.area_id as areaId')
      .where('aa.project_id', '=', String(projectId))
      .where('aa.area_id', 'in', candidateAreaIds.map(String))
      .where('aa.valid_to', 'is', null)
      .where('pm.valid_to', 'is', null)
      .where('pm.role', '=', 'COORDINATOR')
      .where('ac.status', '=', 'ACTIVE')
      .$if(excludeMemberId !== undefined, (query) =>
        query.where('pm.id', '<>', String(excludeMemberId)),
      )
      .execute();

    const coveredAreaIds = new Set(activeCoordinators.map((r) => Number(r.areaId)));
    uncoveredAreaIds = candidateAreaIds.filter((id) => !coveredAreaIds.has(id));
  }

  if (uncoveredAreaIds.length === 0) {
    uncoveredAreaIds = candidateAreaIds;
  }

  if (uncoveredAreaIds.length === 0) {
    return [{ kind: 'UNCOVERED_AREA', refId: null, description: fallbackMessage }];
  }

  const uncoveredAreas = await db
    .selectFrom('area')
    .select(['id', 'code', 'name'])
    .where('id', 'in', uncoveredAreaIds.map(String))
    .execute();
  const areaMap = new Map(uncoveredAreas.map((a) => [Number(a.id), a]));
  const areaCodes = uncoveredAreas.map((a) => a.code);
  const todo = `Phân Điều phối viên khác phụ trách ${areaCodes.join(', ')} (Sửa khu vực) rồi kết thúc vai trò.`;

  const tasks = await db
    .selectFrom('task')
    .select(['id', 'code', 'name', 'status', 'area_id as areaId'])
    .where('project_id', '=', String(projectId))
    .where('area_id', 'in', uncoveredAreaIds.map(String))
    .where('status', 'not in', ['COMPLETED', 'CANCELLED'])
    .orderBy('code')
    .execute();

  const issues = await db
    .selectFrom('issue as issue')
    .innerJoin('task as task', 'task.id', 'issue.task_id')
    .select([
      'issue.id as id',
      'issue.content as content',
      'issue.status as status',
      'task.code as taskCode',
      'task.area_id as areaId',
    ])
    .where('task.project_id', '=', String(projectId))
    .where('task.area_id', 'in', uncoveredAreaIds.map(String))
    .where('issue.status', '<>', 'CLOSED')
    .orderBy('issue.id')
    .execute();

  const blockers: Blocker[] = [
    ...tasks.map((task) => {
      const area = areaMap.get(Number(task.areaId));
      const areaPrefix = area ? `${area.code} ${area.name}: ` : '';
      return {
        kind: 'OPEN_TASK' as const,
        refId: Number(task.id),
        description: `${areaPrefix}${task.code} ${task.name} (${TASK_STATUS_LABEL[task.status as TaskStatus]})`,
        todo,
        screen: 'MH-W16',
      };
    }),
    ...issues.map((issue) => {
      const area = areaMap.get(Number(issue.areaId));
      const areaPrefix = area ? `${area.code} ${area.name} — ` : '';
      return {
        kind: 'OPEN_ISSUE' as const,
        refId: Number(issue.id),
        description: `${areaPrefix}Vướng mắc: ${issue.content} (${issue.taskCode}): ${ISSUE_STATUS_LABEL[issue.status as IssueStatus]}`,
        todo,
        screen: 'MH-W19',
      };
    }),
  ];

  if (blockers.length === 0) {
    return [{ kind: 'UNCOVERED_AREA', refId: null, description: fallbackMessage, todo }];
  }

  return blockers;
}
