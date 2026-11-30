import {
  COMMANDS,
  ACCOUNT_STATUS_LABEL,
  CATALOG_STATUS_LABEL,
  CHECKLIST_GROUP_LABEL,
  CHECKLIST_RESULT_LABEL,
  CREW_MEMBER_ROLE_LABEL,
  CREW_STATUS_LABEL,
  EXCEPTION_STATUS_LABEL,
  INSPECTION_REQUEST_STATUS_LABEL,
  INSPECTION_REQUEST_TYPE_LABEL,
  ISSUE_CATEGORY_LABEL,
  ISSUE_LEVEL_LABEL,
  ISSUE_STATUS_LABEL,
  PROJECT_STATUS_LABEL,
  ROLE_LABEL,
  REVIEW_DECISION_LABEL,
  REVIEW_STATUS_LABEL,
  PROGRESS_STEP_LABEL,
  TASK_STATUS_LABEL,
  TRANSITION_ACTION_LABEL,
  type CommandCode,
  type Role,
  type TaskTransitionAction,
} from '@vinacon/shared';
import { sql } from 'kysely';
import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
import type { QueryHandler, QueryParsed } from './types';

type AuditParams = QueryParsed<'AUDIT_LOG'>;

const COMPANY_OBJECT_TYPES = ['account', 'crew', 'crew_member', 'trade', 'project'] as const;

const PROJECT_OBJECT_TYPES = [
  'project', 'project_threshold', 'project_section', 'area', 'project_member', 'area_assignment', 'project_crew',
  'work_type', 'catalog_version', 'checklist_item', 'inspection_point', 'inspection_criterion', 'task', 'task_predecessor',
  'crew_assignment', 'checklist_result', 'progress_update', 'daily_log', 'crew_report', 'review_request', 'start_exception',
  'start_exception_item', 'inspection_request', 'inspection', 'criterion_result', 'inspection_photo', 'issue',
] as const;

const OBJECT_TYPE_LABELS: Record<string, string> = {
  account: 'Tài khoản',
  trade: 'Nghề',
  crew: 'Tổ',
  crew_member: 'Thành viên Tổ',
  project: 'Dự án',
  project_threshold: 'Cấu hình ngưỡng',
  project_section: 'Hạng mục',
  area: 'Khu vực',
  project_member: 'Thành viên dự án',
  area_assignment: 'Khu vực phụ trách',
  project_crew: 'Tổ tham gia dự án',
  work_type: 'Loại công việc',
  catalog_version: 'Phiên bản danh mục',
  checklist_item: 'Mục rà điều kiện',
  inspection_point: 'Mốc kiểm',
  inspection_criterion: 'Tiêu chí kiểm',
  task: 'Công việc',
  task_predecessor: 'Quan hệ tiền nhiệm',
  crew_assignment: 'Phân công Tổ',
  checklist_result: 'Kết quả rà điều kiện',
  progress_update: 'Cập nhật tiến độ',
  daily_log: 'Nhật ký',
  crew_report: 'Báo cáo cấp tổ',
  review_request: 'Yêu cầu xem xét',
  start_exception: 'Ngoại lệ',
  start_exception_item: 'Mục ngoại lệ',
  inspection_request: 'Yêu cầu kiểm',
  inspection: 'Lần kiểm',
  criterion_result: 'Kết quả tiêu chí',
  inspection_photo: 'Ảnh kiểm',
  issue: 'Vướng mắc',
};

const FIELD_LABELS: Record<string, string> = {
  created_by: 'Người tạo',
  code: 'Mã',
  name: 'Tên',
  description: 'Mô tả',
  location: 'Địa điểm',
  location_desc: 'Mô tả vị trí',
  investor: 'Chủ đầu tư',
  planned_start_date: 'Ngày bắt đầu dự kiến',
  planned_end_date: 'Ngày kết thúc dự kiến',
  due_date: 'Hạn',
  effective_due_date: 'Hạn hiệu lực',
  planned_quantity: 'Khối lượng dự kiến',
  unit: 'Đơn vị',
  technical_requirements: 'Yêu cầu kỹ thuật',
  reference_documents: 'Tài liệu tham chiếu',
  status: 'Trạng thái',
  progress_step: 'Bước tiến độ',
  cumulative_quantity: 'Khối lượng cộng dồn',
  crew_id: 'Tổ được giao',
  revoked_at: 'Thời điểm thu hồi',
  revoke_reason: 'Lý do thu hồi',
  accepted_at: 'Thời điểm tiếp nhận',
  accepted_by: 'Người tiếp nhận',
  assigned_by: 'Người giao',
  assigned_at: 'Thời điểm giao',
  actor_role: 'Vai trò',
  full_name: 'Họ tên',
  job_title: 'Chức danh',
  email: 'Email',
  phone: 'Số điện thoại',
  is_admin: 'Quản trị viên',
  is_active: 'Trạng thái sử dụng',
  lock_reason: 'Lý do khóa',
  password_changed: 'Mật khẩu',
  trade_id: 'Nghề',
  project_id: 'Dự án',
  section_id: 'Hạng mục',
  area_id: 'Khu vực',
  work_type_id: 'Loại công việc',
  catalog_version_id: 'Phiên bản danh mục',
  task_id: 'Công việc',
  predecessor_id: 'Công việc tiền nhiệm',
  member_id: 'Thành viên dự án',
  account_id: 'Tài khoản',
  role: 'Vai trò',
  valid_from: 'Hiệu lực từ',
  valid_to: 'Hiệu lực đến',
  joined_on: 'Ngày tham gia',
  left_on: 'Ngày rời',
  leave_reason: 'Lý do rời',
  content: 'Nội dung',
  item_group: 'Nhóm',
  is_mandatory: 'Bắt buộc',
  sort_order: 'Thứ tự',
  timing: 'Thời điểm kiểm',
  waived_by_exception_id: 'Ngoại lệ được chấp nhận',
  conclusion: 'Kết luận',
  result: 'Kết quả',
  defect: 'Mô tả lỗi',
  category: 'Loại vướng mắc',
  level: 'Cấp xử lý',
  is_blocking: 'Chặn Công việc',
  handler_id: 'Người xử lý',
  reporter_id: 'Người ghi nhận',
  escalation_count: 'Số lần chuyển cấp',
  resolved_at: 'Thời điểm xử lý',
  closed_at: 'Thời điểm đóng',
  resolution_note: 'Cách xử lý',
  change_note: 'Nội dung thay đổi',
  version_no: 'Phiên bản',
  threshold_hours: 'Ngưỡng thời gian',
  project_threshold_id: 'Cấu hình ngưỡng',
  read_at: 'Thời điểm đã xem',
  password_hash: 'Mật khẩu',
  token_hash: 'Mã xác thực',
};

const SENSITIVE_KEYS = new Set(['password_hash', 'token_hash', 'access_token', 'refresh_token', 'session_token']);
const OMITTED_FIELDS = new Set(['id', 'created_at', 'updated_at', 'client_uuid', 'must_change_password']);

type AuditValues = Record<string, unknown>;

type AuditForeignKey = 'work_type_id' | 'version_id' | 'point_id' | 'exception_id' | 'inspection_id';

export const AUDIT_LOG: QueryHandler<'AUDIT_LOG'> = async (ctx, params) => {
  const page = params.page;
  const pageSize = params.pageSize;
  if (params.from && params.to && params.from > params.to) {
    throw new ApiError('VALIDATION', 'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc');
  }

  const isAdmin = ctx.actingRole === 'ADMIN';
  const isCompanyMode = isAdmin && params.projectId === undefined;
  if (isAdmin && params.projectId !== undefined) {
    const project = await db.selectFrom('project')
      .select('id')
      .where('id', '=', String(params.projectId))
      .executeTakeFirst();
    if (!project) throw new ApiError('NOT_FOUND', 'Không tìm thấy dự án');
  }

  let accessibleProjectIds: number[];
  if (isCompanyMode) accessibleProjectIds = [];
  else if (isAdmin && params.projectId !== undefined) accessibleProjectIds = [params.projectId];
  else if (params.projectId === undefined) {
    accessibleProjectIds = [...ctx.projects.entries()]
      .filter(([, project]) => project.roles.has(ctx.actingRole as Role))
      .map(([projectId]) => projectId);
  } else accessibleProjectIds = [params.projectId];

  if (!isAdmin && accessibleProjectIds.some((projectId) => !ctx.projects.get(projectId)?.roles.has(ctx.actingRole as Role))) {
    throw new ApiError('FORBIDDEN', 'Bạn không có quyền xem lịch sử của dự án này');
  }

  const coordinatorScopes = ctx.actingRole === 'COORDINATOR'
    ? accessibleProjectIds.map((projectId) => ({
        projectId,
        areaIds: [...(ctx.projects.get(projectId)?.areaIds ?? [])],
      }))
    : [];

  const scopedQuery = createScopedQuery(isCompanyMode, accessibleProjectIds, coordinatorScopes);
  const filterOptions = await loadFilterOptions(scopedQuery, isCompanyMode);

  let taskId: string | undefined;
  if (params.objectType === 'task' && params.objectId && !/^\d+$/.test(params.objectId)) {
    if (isCompanyMode || accessibleProjectIds.length === 0) {
      taskId = '';
    } else {
      const task = await db.selectFrom('task')
        .select('id')
        .where('project_id', 'in', accessibleProjectIds.map(String))
        .where('code', '=', params.objectId.trim())
        .executeTakeFirst();
      taskId = task ? String(task.id) : '';
    }
  } else if (params.objectType === 'task' && params.objectId) {
    taskId = params.objectId.trim();
  }

  const filteredQuery = applyFilters(scopedQuery, params, taskId);
  const count = await filteredQuery
    .select((expression) => expression.fn.countAll().as('total'))
    .executeTakeFirstOrThrow();
  const rows = await filteredQuery
    .select([
      'log.id as id',
      'log.occurred_at as occurredAt',
      'log.device_time as deviceTime',
      'log.actor_id as actorId',
      'actor.full_name as actorName',
      'log.actor_role as actorRole',
      'log.action as action',
      'log.object_type as objectType',
      'log.object_id as objectId',
        resolvedProjectIdSql().as('projectId'),
      'log.old_values as oldValues',
      'log.new_values as newValues',
      'log.reason as reason',
      objectDisplayName(),
    ])
    .orderBy('log.occurred_at', 'desc')
    .orderBy('log.id', 'desc')
    .limit(pageSize)
    .offset((page - 1) * pageSize)
    .execute();

  const references = await loadReferenceLabels(rows);
  return {
    items: rows.map((row) => {
      const actorRole = row.actorRole;
      const actorIsSystem = row.actorId === null || actorRole === 'SYSTEM';
      const changes = buildChanges(row.oldValues, row.newValues, row.objectType, references);
      return {
        id: Number(row.id),
        occurredAt: asIsoString(row.occurredAt),
        deviceTime: row.deviceTime ? asIsoString(row.deviceTime) : null,
        actorId: row.actorId === null ? null : Number(row.actorId),
        actorName: actorIsSystem ? 'Hệ thống' : row.actorName ?? 'Tài khoản đã khóa',
        actorRole,
        actorRoleLabel: actorIsSystem ? 'Hệ thống' : actorRole ? roleLabel(actorRole) : '—',
        action: row.action,
        actionLabel: actionLabel(row.action, row.objectType),
        objectType: row.objectType,
        objectTypeLabel: OBJECT_TYPE_LABELS[row.objectType] ?? row.objectType,
        objectId: row.objectId,
        objectName: row.objectDisplayName,
        projectId: row.projectId === null ? null : Number(row.projectId),
        changes,
        reason: row.reason,
      };
    }),
    total: Number(count.total),
    page,
    pageSize,
    filterOptions,
  };
};

function createScopedQuery(
  isCompanyMode: boolean,
  projectIds: number[],
  coordinatorScopes: Array<{ projectId: number; areaIds: number[] }>,
) {
  let query = db.selectFrom('audit_log as log')
    .leftJoin('account as actor', 'actor.id', 'log.actor_id');

  if (isCompanyMode) {
    query = query.where('log.object_type', 'in', [...COMPANY_OBJECT_TYPES]);
  } else if (projectIds.length === 0) {
    query = query.where(sql<boolean>`false`);
  } else {
    query = query.where(sql<boolean>`
      ${resolvedProjectIdSql()} IN (${sql.join(projectIds.map((projectId) => sql`${String(projectId)}`))})
    `);
    if (coordinatorScopes.length > 0) {
      const scopeClauses = coordinatorScopes
        .filter((scope) => scope.areaIds.length > 0)
        .map((scope) => coordinatorAreaCondition(scope.projectId, scope.areaIds));
      query = scopeClauses.length === 0
        ? query.where(sql<boolean>`false`)
        : query.where(sql<boolean>`(${sql.join(scopeClauses, sql` OR `)})`);
    }
  }
  return query;
}

function resolvedProjectIdSql() {
  return sql<string | null>`COALESCE(
    log.project_id::text,
    CASE log.object_type
      WHEN 'catalog_version' THEN (
        SELECT scopedType.project_id::text
        FROM work_type scopedType
        WHERE scopedType.id = COALESCE(
          (SELECT scopedVersion.work_type_id FROM catalog_version scopedVersion WHERE scopedVersion.id::text = log.object_id),
          ${auditForeignKey('work_type_id')}
        )
      )
      WHEN 'checklist_item' THEN (
        SELECT scopedType.project_id::text
        FROM catalog_version scopedVersion
        JOIN work_type scopedType ON scopedType.id = scopedVersion.work_type_id
        WHERE scopedVersion.id = COALESCE(
          (SELECT scopedItem.version_id FROM checklist_item scopedItem WHERE scopedItem.id::text = log.object_id),
          ${auditForeignKey('version_id')}
        )
      )
      WHEN 'inspection_point' THEN (
        SELECT scopedType.project_id::text
        FROM catalog_version scopedVersion
        JOIN work_type scopedType ON scopedType.id = scopedVersion.work_type_id
        WHERE scopedVersion.id = COALESCE(
          (SELECT scopedPoint.version_id FROM inspection_point scopedPoint WHERE scopedPoint.id::text = log.object_id),
          ${auditForeignKey('version_id')}
        )
      )
      WHEN 'inspection_criterion' THEN (
        SELECT scopedType.project_id::text
        FROM inspection_point scopedPoint
        JOIN catalog_version scopedVersion ON scopedVersion.id = scopedPoint.version_id
        JOIN work_type scopedType ON scopedType.id = scopedVersion.work_type_id
        WHERE scopedPoint.id = COALESCE(
          (SELECT scopedCriterion.point_id FROM inspection_criterion scopedCriterion WHERE scopedCriterion.id::text = log.object_id),
          ${auditForeignKey('point_id')}
        )
      )
      WHEN 'start_exception_item' THEN (
        SELECT scopedTask.project_id::text
        FROM start_exception scopedException
        JOIN task scopedTask ON scopedTask.id = scopedException.task_id
        WHERE scopedException.id = COALESCE(
          (SELECT scopedItem.exception_id FROM start_exception_item scopedItem WHERE scopedItem.id::text = log.object_id),
          ${auditForeignKey('exception_id')}
        )
      )
      WHEN 'criterion_result' THEN (
        SELECT scopedTask.project_id::text
        FROM inspection scopedInspection
        JOIN task scopedTask ON scopedTask.id = scopedInspection.task_id
        WHERE scopedInspection.id = COALESCE(
          (SELECT scopedResult.inspection_id FROM criterion_result scopedResult WHERE scopedResult.id::text = log.object_id),
          ${auditForeignKey('inspection_id')}
        )
      )
      WHEN 'inspection_photo' THEN (
        SELECT scopedTask.project_id::text
        FROM inspection scopedInspection
        JOIN task scopedTask ON scopedTask.id = scopedInspection.task_id
        WHERE scopedInspection.id = COALESCE(
          (SELECT scopedPhoto.inspection_id FROM inspection_photo scopedPhoto WHERE scopedPhoto.id::text = log.object_id),
          ${auditForeignKey('inspection_id')}
        )
      )
      ELSE NULL
    END
  )`;
}

function auditForeignKey(field: AuditForeignKey) {
  return sql<bigint | null>`NULLIF(COALESCE(log.new_values ->> ${field}, log.old_values ->> ${field}), '')::bigint`;
}

// Cần xác thực khi khảo sát thực tế: Điều phối viên có được xem nhật ký các đối tượng cấp dự án ngoài khu vực phụ trách không?
function coordinatorAreaCondition(projectId: number, areaIds: number[]) {
  const areaList = sql.join(areaIds.map((areaId) => sql`${areaId}`));
  return sql<boolean>`(
      ${resolvedProjectIdSql()} = ${String(projectId)}
    AND CASE
      WHEN log.object_type = 'task' THEN EXISTS (
        SELECT 1 FROM task scopedTask
        WHERE scopedTask.id::text = log.object_id
          AND scopedTask.project_id = ${projectId}
          AND scopedTask.area_id IN (${areaList})
      )
      WHEN log.object_type = 'area' THEN EXISTS (
        SELECT 1 FROM area scopedArea
        WHERE scopedArea.id::text = log.object_id
          AND scopedArea.project_id = ${projectId}
          AND scopedArea.id IN (${areaList})
      )
      WHEN log.object_type = 'project_section' THEN EXISTS (
        SELECT 1 FROM project_section scopedSection
        JOIN area scopedArea ON scopedArea.section_id = scopedSection.id
        WHERE scopedSection.id::text = log.object_id
          AND scopedSection.project_id = ${projectId}
          AND scopedArea.id IN (${areaList})
      )
      WHEN log.object_type = 'area_assignment' THEN EXISTS (
        SELECT 1 FROM area_assignment scopedAssignment
        WHERE scopedAssignment.id::text = log.object_id
          AND scopedAssignment.project_id = ${projectId}
          AND scopedAssignment.area_id IN (${areaList})
      )
      WHEN log.object_type = 'crew_assignment' THEN EXISTS (
        SELECT 1 FROM crew_assignment scopedAssignment
        JOIN task scopedTask ON scopedTask.id = scopedAssignment.task_id
        WHERE scopedAssignment.id::text = log.object_id
          AND scopedTask.project_id = ${projectId}
          AND scopedTask.area_id IN (${areaList})
      )
      WHEN log.object_type = 'task_predecessor' THEN EXISTS (
        SELECT 1 FROM task scopedTask
        WHERE scopedTask.id::text = split_part(log.object_id, '/', 1)
          AND scopedTask.project_id = ${projectId}
          AND scopedTask.area_id IN (${areaList})
      )
      WHEN log.object_type = 'checklist_result' THEN EXISTS (
        SELECT 1 FROM checklist_result scopedResult
        JOIN task scopedTask ON scopedTask.id = scopedResult.task_id
        WHERE scopedResult.id::text = log.object_id
          AND scopedTask.project_id = ${projectId}
          AND scopedTask.area_id IN (${areaList})
      )
      WHEN log.object_type = 'progress_update' THEN EXISTS (
        SELECT 1 FROM progress_update scopedUpdate
        JOIN task scopedTask ON scopedTask.id = scopedUpdate.task_id
        WHERE scopedUpdate.id::text = log.object_id
          AND scopedTask.project_id = ${projectId}
          AND scopedTask.area_id IN (${areaList})
      )
      WHEN log.object_type = 'daily_log' THEN EXISTS (
        SELECT 1 FROM daily_log scopedLog
        JOIN task scopedTask ON scopedTask.id = scopedLog.task_id
        WHERE scopedLog.id::text = log.object_id
          AND scopedTask.project_id = ${projectId}
          AND scopedTask.area_id IN (${areaList})
      )
      WHEN log.object_type = 'crew_report' THEN EXISTS (
        SELECT 1 FROM crew_report scopedReport
        JOIN task scopedTask ON scopedTask.id = scopedReport.task_id
        WHERE scopedReport.id::text = log.object_id
          AND scopedTask.project_id = ${projectId}
          AND scopedTask.area_id IN (${areaList})
      )
      WHEN log.object_type = 'review_request' THEN EXISTS (
        SELECT 1 FROM review_request scopedRequest
        JOIN task scopedTask ON scopedTask.id = scopedRequest.task_id
        WHERE scopedRequest.id::text = log.object_id
          AND scopedTask.project_id = ${projectId}
          AND scopedTask.area_id IN (${areaList})
      )
      WHEN log.object_type = 'start_exception' THEN EXISTS (
        SELECT 1 FROM start_exception scopedException
        JOIN task scopedTask ON scopedTask.id = scopedException.task_id
        WHERE scopedException.id::text = log.object_id
          AND scopedTask.project_id = ${projectId}
          AND scopedTask.area_id IN (${areaList})
      )
      WHEN log.object_type = 'start_exception_item' THEN EXISTS (
        SELECT 1 FROM start_exception_item scopedItem
        JOIN start_exception scopedException ON scopedException.id = scopedItem.exception_id
        JOIN task scopedTask ON scopedTask.id = scopedException.task_id
        WHERE scopedItem.id::text = log.object_id
          AND scopedTask.project_id = ${projectId}
          AND scopedTask.area_id IN (${areaList})
      )
      WHEN log.object_type = 'inspection_request' THEN EXISTS (
        SELECT 1 FROM inspection_request scopedRequest
        JOIN task scopedTask ON scopedTask.id = scopedRequest.task_id
        WHERE scopedRequest.id::text = log.object_id
          AND scopedTask.project_id = ${projectId}
          AND scopedTask.area_id IN (${areaList})
      )
      WHEN log.object_type = 'inspection' THEN EXISTS (
        SELECT 1 FROM inspection scopedInspection
        JOIN inspection_request scopedRequest ON scopedRequest.id = scopedInspection.request_id
        JOIN task scopedTask ON scopedTask.id = scopedRequest.task_id
        WHERE scopedInspection.id::text = log.object_id
          AND scopedTask.project_id = ${projectId}
          AND scopedTask.area_id IN (${areaList})
      )
      WHEN log.object_type = 'criterion_result' THEN EXISTS (
        SELECT 1 FROM criterion_result scopedResult
        JOIN inspection scopedInspection ON scopedInspection.id = scopedResult.inspection_id
        JOIN inspection_request scopedRequest ON scopedRequest.id = scopedInspection.request_id
        JOIN task scopedTask ON scopedTask.id = scopedRequest.task_id
        WHERE scopedResult.id::text = log.object_id
          AND scopedTask.project_id = ${projectId}
          AND scopedTask.area_id IN (${areaList})
      )
      WHEN log.object_type = 'inspection_photo' THEN EXISTS (
        SELECT 1 FROM inspection_photo scopedPhoto
        JOIN inspection scopedInspection ON scopedInspection.id = scopedPhoto.inspection_id
        JOIN inspection_request scopedRequest ON scopedRequest.id = scopedInspection.request_id
        JOIN task scopedTask ON scopedTask.id = scopedRequest.task_id
        WHERE scopedPhoto.id::text = log.object_id
          AND scopedTask.project_id = ${projectId}
          AND scopedTask.area_id IN (${areaList})
      )
      WHEN log.object_type = 'issue' THEN EXISTS (
        SELECT 1 FROM issue scopedIssue
        JOIN task scopedTask ON scopedTask.id = scopedIssue.task_id
        WHERE scopedIssue.id::text = log.object_id
          AND scopedTask.project_id = ${projectId}
          AND scopedTask.area_id IN (${areaList})
      )
      WHEN log.object_type IN ('project', 'project_threshold', 'project_crew', 'work_type', 'catalog_version') THEN true
      WHEN log.object_type IN ('checklist_item', 'inspection_point', 'inspection_criterion') THEN true
      ELSE false
    END
  )`;
}

function applyFilters(query: ReturnType<typeof createScopedQuery>, params: AuditParams, taskId?: string) {
  let filtered = query;
  if (params.objectType === 'task') {
    if (taskId === '') return filtered.where(sql<boolean>`false`);
    filtered = filtered.where((expression) => expression.or([
      expression('log.object_type', '=', 'task'),
      sql<boolean>`log.object_type = 'crew_assignment' AND EXISTS (
        SELECT 1 FROM crew_assignment linkedAssignment
        WHERE linkedAssignment.id::text = log.object_id
          ${taskId === undefined ? sql`` : sql`AND linkedAssignment.task_id::text = ${taskId}`}
      )`,
    ]));
  } else if (params.objectType) {
    filtered = filtered.where('log.object_type', '=', params.objectType);
  }

  if (params.objectId && params.objectType !== 'task') {
    filtered = filtered.where('log.object_id', '=', params.objectId.trim());
  } else if (params.objectType === 'task' && taskId) {
    filtered = filtered.where((expression) => expression.or([
      expression.and([
        expression('log.object_type', '=', 'task'),
        expression('log.object_id', '=', taskId),
      ]),
      expression.and([
        expression('log.object_type', '=', 'crew_assignment'),
        sql<boolean>`EXISTS (
          SELECT 1 FROM crew_assignment linkedAssignment
          WHERE linkedAssignment.id::text = log.object_id
            AND linkedAssignment.task_id::text = ${taskId}
        )`,
      ]),
    ]));
  }

  if (params.actorId !== undefined) filtered = filtered.where('log.actor_id', '=', String(params.actorId));
  if (params.action) filtered = filtered.where('log.action', '=', params.action);
  if (params.from) filtered = filtered.where('log.occurred_at', '>=', vnDayStart(params.from));
  if (params.to) filtered = filtered.where('log.occurred_at', '<', vnNextDay(params.to));
  return filtered;
}

async function loadFilterOptions(query: ReturnType<typeof createScopedQuery>, isCompanyMode: boolean) {
  const [actorRows, actionRows] = await Promise.all([
    query.select([
      'log.actor_id as actorId',
      'actor.full_name as actorName',
      'log.actor_role as actorRole',
    ])
      .where('log.actor_id', 'is not', null)
      .groupBy(['log.actor_id', 'actor.full_name', 'log.actor_role'])
      .orderBy('actor.full_name', 'asc')
      .execute(),
    query.select('log.action as action').distinct().orderBy('log.action', 'asc').execute(),
  ]);

  const actors = new Map<number, string>();
  for (const actor of actorRows) {
    const id = Number(actor.actorId);
    const name = actor.actorName ?? 'Tài khoản đã khóa';
    const label = actor.actorRole ? `${name} · ${roleLabel(actor.actorRole)}` : name;
    if (!actors.has(id)) actors.set(id, label);
  }

  const objectTypes = (isCompanyMode ? COMPANY_OBJECT_TYPES : PROJECT_OBJECT_TYPES)
    .map((value) => ({ value, label: OBJECT_TYPE_LABELS[value] ?? value }));
  return {
    actors: [...actors].map(([id, label]) => ({ id, label })),
    actions: actionRows.map(({ action }) => ({ value: action, label: actionLabel(action) })),
    objectTypes,
  };
}

function objectDisplayName() {
  return sql<string | null>`CASE
    WHEN log.object_type = 'area_assignment' THEN (
      SELECT a.code || ' · ' || a.name FROM area a
      WHERE a.id::text = COALESCE(log.new_values->>'area_id', log.old_values->>'area_id')
    )
    WHEN log.object_type = 'project_member' THEN (
      SELECT a.full_name FROM account a
      WHERE a.id::text = COALESCE(log.new_values->>'account_id', log.old_values->>'account_id')
    )
    WHEN log.object_type = 'project_crew' THEN (
      SELECT c.code || ' · ' || c.name FROM crew c
      WHERE c.id::text = COALESCE(log.new_values->>'crew_id', log.old_values->>'crew_id')
    )
    WHEN log.object_type = 'task' THEN (SELECT scopedTask.code FROM task scopedTask WHERE scopedTask.id::text = log.object_id)
    WHEN log.object_type = 'account' THEN (SELECT scopedAccount.full_name FROM account scopedAccount WHERE scopedAccount.id::text = log.object_id)
    WHEN log.object_type = 'crew' THEN (SELECT scopedCrew.code FROM crew scopedCrew WHERE scopedCrew.id::text = log.object_id)
    WHEN log.object_type = 'crew_member' AND log.action = 'CREW_CHANGE_LEADER' THEN (
      SELECT scopedCrew.code FROM crew_member scopedMember
      JOIN crew scopedCrew ON scopedCrew.id = scopedMember.crew_id
      WHERE scopedMember.id::text = log.object_id
    )
    WHEN log.object_type = 'crew_member' THEN COALESCE(
      log.new_values->>'full_name',
      log.old_values->>'full_name',
      (SELECT scopedMember.full_name FROM crew_member scopedMember WHERE scopedMember.id::text = log.object_id)
    )
    WHEN log.object_type = 'trade' THEN (SELECT scopedTrade.name FROM trade scopedTrade WHERE scopedTrade.id::text = log.object_id)
    WHEN log.object_type = 'project' THEN (SELECT scopedProject.code FROM project scopedProject WHERE scopedProject.id::text = log.object_id)
    WHEN log.object_type = 'area' THEN COALESCE(
      log.new_values->>'code',
      log.old_values->>'code',
      (SELECT scopedArea.code FROM area scopedArea WHERE scopedArea.id::text = log.object_id)
    )
    WHEN log.object_type = 'project_section' THEN (SELECT scopedSection.code FROM project_section scopedSection WHERE scopedSection.id::text = log.object_id)
    WHEN log.object_type = 'work_type' THEN (SELECT scopedType.code FROM work_type scopedType WHERE scopedType.id::text = log.object_id)
    WHEN log.object_type = 'catalog_version' THEN (
      SELECT scopedType.code || ' · phiên bản ' || scopedVersion.version_no::text
      FROM catalog_version scopedVersion
      JOIN work_type scopedType ON scopedType.id = scopedVersion.work_type_id
      WHERE scopedVersion.id::text = log.object_id
    )
    WHEN log.object_type = 'issue' THEN (
      SELECT scopedTask.code FROM issue scopedIssue
      JOIN task scopedTask ON scopedTask.id = scopedIssue.task_id
      WHERE scopedIssue.id::text = log.object_id
    )
    WHEN log.object_type = 'start_exception' THEN (
      SELECT scopedTask.code FROM start_exception scopedException
      JOIN task scopedTask ON scopedTask.id = scopedException.task_id
      WHERE scopedException.id::text = log.object_id
    )
    WHEN log.object_type = 'inspection_request' THEN (
      SELECT scopedTask.code FROM inspection_request scopedRequest
      JOIN task scopedTask ON scopedTask.id = scopedRequest.task_id
      WHERE scopedRequest.id::text = log.object_id
    )
    WHEN log.object_type = 'inspection' THEN (
      SELECT scopedTask.code FROM inspection scopedInspection
      JOIN inspection_request scopedRequest ON scopedRequest.id = scopedInspection.request_id
      JOIN task scopedTask ON scopedTask.id = scopedRequest.task_id
      WHERE scopedInspection.id::text = log.object_id
    )
    WHEN log.object_type = 'crew_assignment' THEN (
      SELECT scopedTask.code FROM crew_assignment scopedAssignment
      JOIN task scopedTask ON scopedTask.id = scopedAssignment.task_id
      WHERE scopedAssignment.id::text = log.object_id
    )
    ELSE NULL
  END`.as('objectDisplayName');
}

// Chỉ tra cứu các tham chiếu xuất hiện trong trang lịch sử đã lọc quyền.
async function loadReferenceLabels(rows: Array<{ oldValues: unknown; newValues: unknown }>) {
  const sources = [
    { fields: ['project_id'], table: 'project', label: sql`ref.code || ' · ' || ref.name` },
    { fields: ['area_id'], table: 'area', label: sql`ref.code || ' · ' || ref.name` },
    { fields: ['section_id'], table: 'project_section', label: sql`ref.code || ' · ' || ref.name` },
    { fields: ['crew_id'], table: 'crew', label: sql`ref.code || ' · ' || ref.name` },
    { fields: ['work_type_id'], table: 'work_type', label: sql`ref.code || ' · ' || ref.name` },
    { fields: ['task_id', 'predecessor_id'], table: 'task', label: sql`ref.code || ' · ' || ref.name` },
    { fields: ['trade_id'], table: 'trade', label: sql`ref.name` },
    { fields: ['account_id', 'created_by', 'assigned_by', 'accepted_by', 'handler_id', 'reporter_id'], table: 'account', label: sql`ref.full_name` },
    { fields: ['member_id'], table: 'project_member', label: sql`(SELECT a.full_name FROM account a WHERE a.id = ref.account_id) || ' · ' || CASE ref.role ${sql.join(Object.entries(ROLE_LABEL).map(([role, label]) => sql`WHEN ${role} THEN ${label}`), sql` `)} ELSE ref.role END` },
  ];
  const labels = new Map<string, string>();
  await Promise.all(sources.map(async (source) => {
    const ids = [...new Set(rows.flatMap(row => [asRecord(row.oldValues), asRecord(row.newValues)])
      .flatMap(values => source.fields.map(field => values[field]))
      .filter(value => typeof value === 'number' || typeof value === 'string')
      .map(String).filter(value => /^\d+$/.test(value)))];
    if (ids.length === 0) return;
    const result = await sql<{ id: string; label: string }>`SELECT ref.id::text AS id, ${source.label} AS label
      FROM ${sql.table(source.table)} AS ref WHERE ref.id::text IN (${sql.join(ids)})`.execute(db);
    for (const row of result.rows) for (const field of source.fields) labels.set(`${field}:${row.id}`, row.label);
  }));
  return labels;
}

function buildChanges(oldValue: unknown, newValue: unknown, objectType: string, references: Map<string, string>) {
  const oldValues = asRecord(oldValue);
  const newValues = asRecord(newValue);
  const keys = [...new Set([...Object.keys(oldValues), ...Object.keys(newValues)])]
    .filter((key) => !SENSITIVE_KEYS.has(key) && !OMITTED_FIELDS.has(key))
    .sort();

  return keys.map((field) => ({
    field,
    fieldLabel: FIELD_LABELS[field] ?? field.replaceAll('_', ' '),
    old: formatValue(field, oldValues[field], objectType, references),
    new: formatValue(field, newValues[field], objectType, references),
  }));
}

function formatValue(field: string, value: unknown, objectType: string, references: Map<string, string>): string | null {
  if (value === undefined || value === null) return null;
  const reference = references.get(`${field}:${String(value)}`);
  if (reference) return reference;
  if (field === 'password_changed' && value === true) return 'Đã thay đổi';
  if (typeof value === 'string') {
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value) && Number.isFinite(Date.parse(value))) {
      const date = new Date(value);
      const options = { timeZone: 'Asia/Ho_Chi_Minh' };
      return `${new Intl.DateTimeFormat('vi-VN', { ...options, hour: '2-digit', minute: '2-digit', hour12: false }).format(date)} ${new Intl.DateTimeFormat('vi-VN', { ...options, day: '2-digit', month: '2-digit', year: 'numeric' }).format(date)}`;
    }
    const label = valueLabel(field, objectType, value);
    if (label) return label;
  }
  if (typeof value === 'boolean') return value ? 'Có' : 'Không';
  if (typeof value === 'string') {
    const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    return date ? `${date[3]}/${date[2]}/${date[1]}` : value;
  }
  if (typeof value === 'number') return String(value);
  return JSON.stringify(sanitizeValue(value));
}

function valueLabel(field: string, objectType: string, value: string): string | undefined {
  if (field === 'role' || field === 'actor_role') {
    if (Object.prototype.hasOwnProperty.call(ROLE_LABEL, value)) return ROLE_LABEL[value as Role];
    if (objectType === 'crew_member' && Object.prototype.hasOwnProperty.call(CREW_MEMBER_ROLE_LABEL, value)) {
      return (CREW_MEMBER_ROLE_LABEL as Record<string, string>)[value];
    }
  }
  const statusLabels = objectType === 'task' ? TASK_STATUS_LABEL
    : objectType === 'project' ? PROJECT_STATUS_LABEL
      : objectType === 'catalog_version' ? CATALOG_STATUS_LABEL
        : objectType === 'start_exception' ? EXCEPTION_STATUS_LABEL
          : objectType === 'issue' ? ISSUE_STATUS_LABEL
            : objectType === 'review_request' ? REVIEW_STATUS_LABEL
              : objectType === 'inspection_request' ? INSPECTION_REQUEST_STATUS_LABEL
                : objectType === 'account' ? ACCOUNT_STATUS_LABEL
                  : objectType === 'crew' ? CREW_STATUS_LABEL
                    : objectType === 'crew_member' ? CREW_MEMBER_ROLE_LABEL
                      : null;
  if (field === 'status' && statusLabels && Object.prototype.hasOwnProperty.call(statusLabels, value)) {
    return (statusLabels as Record<string, string>)[value];
  }
  const valueLabels = field === 'category' ? ISSUE_CATEGORY_LABEL
    : field === 'level' ? ISSUE_LEVEL_LABEL
      : field === 'progress_step' ? PROGRESS_STEP_LABEL
        : field === 'item_group' ? CHECKLIST_GROUP_LABEL
          : field === 'result' ? CHECKLIST_RESULT_LABEL
            : field === 'request_type' ? INSPECTION_REQUEST_TYPE_LABEL
              : field === 'decision' ? REVIEW_DECISION_LABEL
                : null;
  return valueLabels && Object.prototype.hasOwnProperty.call(valueLabels, value)
    ? (valueLabels as Record<string, string>)[value]
    : undefined;
}

function sanitizeValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitizeValue);
  const record = asRecord(value);
  if (Object.keys(record).length === 0) return value;
  return Object.fromEntries(Object.entries(record)
    .filter(([key]) => !SENSITIVE_KEYS.has(key))
    .map(([key, nested]) => [key, sanitizeValue(nested)]));
}

function asRecord(value: unknown): AuditValues {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return value as AuditValues;
}

function roleLabel(value: string): string {
  return Object.prototype.hasOwnProperty.call(ROLE_LABEL, value)
    ? ROLE_LABEL[value as Role]
    : value;
}

function actionLabel(value: string, objectType?: string): string {
  if (value === 'AREA DEACTIVATE') return 'Ngừng dùng khu vực';
  if (value === 'ACTIVATE') {
    if (objectType === 'project_section') return 'Dùng lại hạng mục';
    if (objectType === 'area') return 'Dùng lại khu vực';
    return 'Kích hoạt';
  }
  if (value === 'ISSUE') return 'Ban hành';
  if (value === 'SEED') return 'Khởi tạo dữ liệu';
  if (value === 'INSERT') return 'Tạo';
  if (value === 'UPDATE') return 'Sửa';
  if (value === 'DELETE') return 'Xóa';
  if (Object.prototype.hasOwnProperty.call(TRANSITION_ACTION_LABEL, value)) {
    return TRANSITION_ACTION_LABEL[value as TaskTransitionAction];
  }
  if (Object.prototype.hasOwnProperty.call(COMMANDS, value)) {
    return COMMANDS[value as CommandCode].title;
  }
  const command = Object.entries(COMMANDS).find(([, definition]) => definition.dbActions?.includes(value));
  if (command) return command[1].title;
  return value.replaceAll('_', ' ');
}

function asIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

function vnDayStart(value: string): Date {
  return new Date(`${value}T00:00:00+07:00`);
}

function vnNextDay(value: string): Date {
  const parts = value.split('-').map(Number);
  const year = parts[0] ?? 1970;
  const month = parts[1] ?? 1;
  const day = parts[2] ?? 1;
  return new Date(Date.UTC(year, month - 1, day + 1) - 7 * 60 * 60 * 1000);
}
