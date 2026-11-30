/**
 * DANH MỤC TRUY VẤN (mọi điểm cuối chỉ đọc, phương thức GET). Nguồn duy nhất cho máy chủ và ứng dụng.
 * Luật: mọi truy vấn lọc theo phạm vi quyền (FR-04 (3), RL-19); dữ liệu chưa có trả rỗng, không tự điền.
 * Tham số đường dẫn và chuỗi truy vấn gộp lại rồi kiểm bằng `params`.
 */
import { z } from 'zod';
import {
  CHANNELS,
  CREW_STATUSES,
  EXCEPTION_STATUSES,
  INSPECTION_REQUEST_TYPES,
  ISSUE_CATEGORIES,
  ISSUE_LEVELS,
  ISSUE_STATUSES,
  POINT_TIMINGS,
  PROJECT_STATUSES,
  REVIEW_STATUSES,
  TASK_STATUSES,
  LIST_VIEWS,
  TASK_TRACKING_SORT_FIELDS,
  TASK_TRACKING_REASON_FILTERS,
  type Channel,
  type Role,
} from './enums';
import type { Scope } from './commands';
import { id, isoDate, pageParams } from './schemas';

export interface QueryActor {
  role: Role;
  channels: Channel[];
  scope: Scope;
}

export interface QueryDef<S extends z.ZodTypeAny = z.ZodTypeAny> {
  title: string;
  fr: string[];
  path: string;
  actors: QueryActor[] | 'ANY';
  params: S;
  /** Tên schema trong dto.ts hoặc mô tả ngắn các khóa trả về */
  returns: string;
  /** Nguồn dữ liệu gợi ý trong CSDL */
  source?: string;
}

function def<S extends z.ZodTypeAny>(d: QueryDef<S>): QueryDef<S> {
  return d;
}

const W: Channel[] = ['WEB'];
const M: Channel[] = ['MOBILE'];
const WM: Channel[] = ['WEB', 'MOBILE'];
const ADMIN: QueryActor = { role: 'ADMIN', channels: W, scope: 'COMPANY' };
const PM: QueryActor = { role: 'PROJECT_MANAGER', channels: WM, scope: 'PROJECT' };
const PM_W: QueryActor = { role: 'PROJECT_MANAGER', channels: W, scope: 'PROJECT' };
const CO: QueryActor = { role: 'COORDINATOR', channels: WM, scope: 'PROJECT' };
const CO_W: QueryActor = { role: 'COORDINATOR', channels: W, scope: 'PROJECT' };
const QC: QueryActor = { role: 'QC', channels: WM, scope: 'PROJECT' };
const QC_W: QueryActor = { role: 'QC', channels: W, scope: 'PROJECT' };
const TT_TASK: QueryActor = { role: 'CREW_LEADER', channels: M, scope: 'CREW_OF_TASK' };
const TT_CREW: QueryActor = { role: 'CREW_LEADER', channels: M, scope: 'OWN_CREW' };
const STAFF = [PM, CO, QC];

export const TASK_FORM_PDF_TYPES = [
  'TASK_ASSIGNMENT',
  'PRESTART_CHECKLIST',
  'TASK_REOPEN',
  'CREW_REPORT',
  'CORRECTION_REQUEST',
  'QUALITY_INSPECTION',
  'TASK_ADJUSTMENT',
  'ISSUE_REPORT',
  'PROGRESS_LOG',
  'START_EXCEPTION',
  'REVIEW_REQUEST',
] as const;
export type TaskFormPdfType = (typeof TASK_FORM_PDF_TYPES)[number];

const reportFilters = {
  projectId: id,
  from: isoDate,
  to: isoDate,
  sectionId: z.coerce.number().int().optional(),
  areaId: z.coerce.number().int().optional(),
  crewId: z.coerce.number().int().optional(),
  workTypeId: z.coerce.number().int().optional(),
};

export const QUERIES = {
  // ---------------------------------------------------------------- chung
  ME: def({ title: 'Thông tin người dùng, dự án và vai trò', fr: ['FR-01', 'FR-04'], path: '/me', actors: 'ANY', params: z.object({}), returns: 'meSchema' }),
  TRADES: def({ title: 'Danh sách nghề', fr: ['FR-05', 'FR-13'], path: '/trades', actors: 'ANY', params: z.object({}), returns: '{ id, name }[]' }),
  NOTIFICATIONS: def({
    title: 'Thông báo của tôi',
    fr: ['FR-51'],
    path: '/notifications',
    actors: 'ANY',
    params: pageParams.extend({
      projectId: z.coerce.number().int().positive().optional(),
      unreadOnly: z.preprocess(
        (value) => value === 'true' ? true : value === 'false' ? false : value,
        z.boolean().default(false),
      ),
    }),
    returns: 'notificationSchema[] + total theo bộ lọc, unreadCount của mọi trang trong dự án được chọn hoặc toàn tài khoản',
  }),

  // ---------------------------------------------------------------- QT01, QT02
  ACCOUNTS: def({ title: 'Danh sách tài khoản', fr: ['FR-02'], path: '/accounts', actors: [ADMIN], params: pageParams.extend({ q: z.string().optional(), status: z.enum(['ACTIVE', 'LOCKED']).optional(), view: z.enum(LIST_VIEWS).optional(), isAdmin: z.union([z.boolean(), z.enum(['true', 'false']).transform((value) => value === 'true')]).optional(), projectId: z.coerce.number().int().positive().optional() }), returns: '{ items, total, viewCounts }; tìm kiếm và lọc trạng thái/quản trị viên/dự án (kể cả vai trò đã kết thúc) trước phân trang; mã ID tăng dần, Tất cả xếp Hoạt động trước Đã khóa' }),
  ACCOUNT_OPTIONS: def({
    title: 'Chọn tài khoản Hoạt động (thêm thành viên dự án, chọn Tổ trưởng, chỉ định Quản lý dự án)',
    fr: ['FR-05', 'FR-07', 'FR-09', 'FR-11'],
    path: '/account-options',
    actors: [ADMIN, PM_W],
    params: z.object({ q: z.string().optional(), projectId: z.coerce.number().int().optional() }),
    returns: '{ id, fullName, jobTitle }[] – chỉ tài khoản Hoạt động; không trả số điện thoại, email (GD-08)',
  }),
  ACCOUNT_HOLDINGS: def({ title: 'Việc đang giữ và lịch sử dự án của tài khoản', fr: ['FR-02'], path: '/accounts/:accountId/holdings', actors: [ADMIN], params: z.object({ accountId: id }), returns: '{ leaderOf: crew[], memberships: {project, role}[] (hiệu lực), projectHistory: { project, role, validFrom, validTo }[], openIssues: {project, count}[] }' }),
  CREWS: def({
    title: 'Tra cứu Tổ',
    fr: ['FR-05', 'FR-08'],
    path: '/crews',
    actors: [ADMIN, { ...PM, channels: W }, CO_W],
    params: pageParams.extend({ q: z.string().optional(), tradeId: z.coerce.number().int().optional(), status: z.enum(CREW_STATUSES).optional(), view: z.enum(LIST_VIEWS).optional(), projectId: z.coerce.number().int().optional() }),
    returns: '{ items, total, viewCounts }; lọc trước phân trang, mã Tổ tăng dần, Tất cả xếp Tổ đang hoạt động trước',
  }),
  CREW_PROFILE: def({
    title: 'Hồ sơ Tổ',
    fr: ['FR-06', 'FR-07', 'FR-08'],
    path: '/crews/:crewId',
    actors: [ADMIN, { ...PM, channels: W }, CO_W],
    params: z.object({ crewId: id, atDate: isoDate.optional() }),
    returns: '{ crew, leaderHistory[], members[] (theo đợt), projects[], stats: { completedTasks, firstPassRate, reworkCount } }',
    source: 'crew_member; project_crew; v_first_inspection; inspection',
  }),

  // ---------------------------------------------------------------- QT03, QT04
  PROJECTS: def({ title: 'Danh sách dự án', fr: ['FR-09'], path: '/projects', actors: 'ANY', params: z.object({ q: z.string().optional(), view: z.enum(LIST_VIEWS).optional(), page: z.coerce.number().int().positive().optional(), pageSize: z.coerce.number().int().min(1).max(200).optional() }), returns: 'Không phân trang: mảng dự án cho bộ chọn. Danh sách quản trị: { items, total, viewCounts }; lọc và phân trang tại máy chủ, mã dự án tăng dần, Tất cả xếp dự án còn hoạt động trước dự án đã dừng/kết thúc' }),
  PROJECT: def({ title: 'Thông tin dự án', fr: ['FR-09', 'FR-15'], path: '/projects/:projectId', actors: [ADMIN, PM, CO, QC, { role: 'CREW_LEADER', channels: M, scope: 'PROJECT' }], params: z.object({ projectId: id }), returns: '{ project, thresholds, allowedProjectActions[] }' }),
  PROJECT_STRUCTURE: def({ title: 'Hạng mục, khu vực', fr: ['FR-10'], path: '/projects/:projectId/structure', actors: STAFF, params: z.object({ projectId: id }), returns: 'sections[{ id, code, name, isActive, canDelete, areas[{ id, code, name, locationDesc, isActive, canDelete, coordinatorNames[] }] }]' }),
  PROJECT_MEMBERS: def({ title: 'Thành viên dự án', fr: ['FR-11'], path: '/projects/:projectId/members', actors: [ADMIN, PM_W], params: z.object({ projectId: id, includeEnded: z.coerce.boolean().default(false) }), returns: '{ memberId, accountId, fullName, phone, role, areaIds[], validFrom, validTo }[]' }),
  PROJECT_CREWS: def({ title: 'Tổ tham gia dự án', fr: ['FR-12'], path: '/projects/:projectId/crews', actors: [PM_W, CO_W, QC_W], params: z.object({ projectId: id, includeLeft: z.coerce.boolean().default(false) }), returns: '{ projectCrewId, crewId, code, name, tradeName, leaderName, joinedOn, leftOn, leaveReason }[]' }),
    WORK_TYPES: def({ title: 'Loại công việc', fr: ['FR-13'], path: '/projects/:projectId/work-types', actors: [PM_W, CO_W, QC_W], params: z.object({ projectId: id, onlyUsable: z.coerce.boolean().default(false) }), returns: '{ id, code, name, description, tradeId, isActive, effectiveVersionId, effectiveVersionNo, openVersion: { id, status, versionNo } | null, taskCount, canDelete }[]', source: 'onlyUsable = đang dùng và có phiên bản EFFECTIVE (MH-W14)' }),
    CATALOG_SOURCES: def({ title: 'Loại công việc của dự án khác để sao chép', fr: ['FR-13'], path: '/work-types/copy-sources', actors: [QC_W], params: z.object({ excludeProjectId: z.coerce.number().int().positive() }), returns: '{ workTypeId, projectCode, code, name, effectiveVersionNo }[]' }),
  CATALOG_VERSIONS: def({ title: 'Các phiên bản danh mục', fr: ['FR-14'], path: '/work-types/:workTypeId/versions', actors: [PM_W, QC_W], params: z.object({ workTypeId: id }), returns: '{ id, versionNo, status, draftedByName, issuedByName, issuedAt, supersededAt, taskCount, changeNote, returnReason }[]; mới nhất trước' }),
  CATALOG_VERSION: def({ title: 'Nội dung phiên bản danh mục', fr: ['FR-14', 'FR-19'], path: '/catalog-versions/:versionId', actors: [PM, CO, QC, { role: 'CREW_LEADER', channels: M, scope: 'PROJECT' }], params: z.object({ versionId: id }), returns: 'catalogVersionSchema' }),

  // ---------------------------------------------------------------- Công việc
  TASK_TRACKING: def({
    title: 'Theo dõi Công việc',
    fr: ['FR-16', 'FR-33', 'FR-48'],
    path: '/projects/:projectId/tasks',
    actors: [PM, CO, { ...QC, channels: W }],
    params: pageParams.extend({
      projectId: id,
        /** Danh sách mã Công việc được mở từ số liệu tổng quan (FR-44, GD-10) */
        ids: z.string().optional(),
      sectionId: z.coerce.number().int().optional(),
      areaId: z.coerce.number().int().optional(),
      crewId: z.coerce.number().int().optional(),
      workTypeId: z.coerce.number().int().optional(),
      status: z.enum(TASK_STATUSES).optional(),
      /** Bộ lọc Cảnh báo TP-08 dùng trên màn Theo dõi và Tổng quan */
      warning: z.enum(['DUE_SOON', 'OVERDUE', 'BEHIND', 'BLOCKING_ISSUE', 'ATTENTION']).optional(),
      /** Lọc theo nguyên nhân suy ra từ truy vấn sức khỏe dùng chung. */
      reason: z.enum(TASK_TRACKING_REASON_FILTERS).optional(),
      from: isoDate.optional(),
      to: isoDate.optional(),
      /** Mặc định của Điều phối viên là khu vực phụ trách (GD-09); false để xem toàn dự án */
      myAreasOnly: z.coerce.boolean().optional(),
      warningsFirst: z.coerce.boolean().default(false),
      q: z.string().optional(),
      view: z.enum(LIST_VIEWS).optional(),
      sortBy: z.enum(TASK_TRACKING_SORT_FIELDS).optional(),
      sortDirection: z.enum(['asc', 'desc']).default('asc'),
    }),
    returns: '{ items: taskCardSchema[] (không có actions), total, viewCounts: { open, processed, total } }. Trả chỉ số và lý do từ v_task_health theo cùng quy tắc MH-W21; lọc và sắp trước phân trang; QC có thể dùng để mở danh sách Công việc khi truy vết (FR-48, MH-W25)',
    source: 'v_task_tracking, v_task_health, issue, start_exception, start_blockers, inspection, progress_update',
  }),
  MY_CREW_TASKS: def({ title: 'Công việc của Tổ', fr: ['FR-19', 'FR-25', 'FR-28'], path: '/projects/:projectId/my-crew-tasks', actors: [{ role: 'CREW_LEADER', channels: M, scope: 'PROJECT' }], params: z.object({ projectId: id, status: z.enum(TASK_STATUSES).optional(), view: z.enum(LIST_VIEWS).optional() }), returns: '{ items: taskCardSchema[], total, viewCounts } khi truyền view (có actions khi mục đang mở; thứ tự theo nhóm cần làm, GD-01)' }),
    TASK: def({ title: 'Chi tiết Công việc', fr: ['FR-17', 'FR-19', 'FR-33', 'FR-42', 'FR-43'], path: '/tasks/:taskId', actors: [PM, CO, QC, TT_TASK], params: z.object({ taskId: id }), returns: 'taskDetailSchema' }),
  TASK_TIMELINE: def({ title: 'Truy vết Công việc (dòng thời gian)', fr: ['FR-43', 'FR-48'], path: '/tasks/:taskId/timeline', actors: [{ ...PM, channels: W }, CO_W, QC_W, TT_TASK], params: z.object({ taskId: id }), returns: 'timelineItemSchema[]', source: 'task_status_history, crew_assignment, checklist_result, start_exception, review_request, progress_update, daily_log, inspection, issue, crew_report, audit_log' }),
  TASK_START_BLOCKERS: def({ title: 'Điều kiện bắt đầu còn thiếu', fr: ['FR-22', 'FR-25'], path: '/tasks/:taskId/start-blockers', actors: [TT_TASK, CO, PM], params: z.object({ taskId: id }), returns: 'blockerSchema[]', source: 'start_blockers()' }),
  TASK_COMPLETE_BLOCKERS: def({ title: 'Điều kiện xác nhận Hoàn tất còn thiếu', fr: ['FR-42'], path: '/tasks/:taskId/complete-blockers', actors: [CO], params: z.object({ taskId: id }), returns: 'blockerSchema[]', source: 'complete_blockers()' }),
  TASK_DEPENDENTS: def({ title: 'Công việc phụ thuộc', fr: ['FR-36', 'FR-43'], path: '/tasks/:taskId/dependents', actors: [PM, CO], params: z.object({ taskId: id }), returns: '{ id, code, name, status, areaCode }[]', source: 'task_predecessor.predecessor_id = taskId' }),
  TASK_PREDECESSOR_OPTIONS: def({ title: 'Công việc chọn được làm việc tiền nhiệm', fr: ['FR-17'], path: '/tasks/:taskId/predecessor-options', actors: [CO_W], params: z.object({ taskId: id, q: z.string().optional() }), returns: '{ id, code, name, status }[] (cùng dự án, khác chính nó, chưa Đã hủy)' }),
  CREW_LOAD: def({ title: 'Tải của Tổ khi giao', fr: ['FR-18'], path: '/projects/:projectId/crew-load', actors: [CO_W], params: z.object({ projectId: id, from: isoDate, to: isoDate, workTypeId: z.coerce.number().int().optional() }), returns: '{ crewId, code, name, tradeMatches, openTasks: { code, name, status, plannedStartDate, effectiveDueDate }[] }[] (Tổ đúng nghề lên đầu)' }),
  DAILY_LOGS: def({ title: 'Nhật ký theo ngày, khu vực', fr: ['FR-27'], path: '/projects/:projectId/daily-logs', actors: [PM, CO], params: z.object({ projectId: id, date: isoDate, areaId: z.coerce.number().int().optional() }), returns: '{ id, taskCode, logDate, content, workerCount, recordedByName, recordedAt, receivedAt, correctsLogId }[]' }),
  CREW_REPORT_PREFILL: def({ title: 'Tóm tắt điền sẵn cho báo cáo cấp tổ', fr: ['FR-41'], path: '/tasks/:taskId/crew-report-prefill', actors: [TT_TASK, CO], params: z.object({ taskId: id }), returns: '{ summary, previousSubmissions[], lastRevisionReason }', source: 'Mẫu: "<Loại công việc> <khu vực> – <Tổ>; bắt đầu dd/mm, Thi công xong dd/mm, Đạt dd/mm; khối lượng a/b <đơn vị>"' }),
  CREW_MEMBERS: def({ title: 'Thành viên Tổ của tôi', fr: ['FR-06'], path: '/crews/:crewId/members', actors: [TT_CREW, ADMIN], params: z.object({ crewId: id, atDate: isoDate.optional() }), returns: '{ id, fullName, role, note, validFrom, validTo }[]' }),

  // ---------------------------------------------------------------- QT07, QT08
  REVIEW_REQUESTS: def({ title: 'Yêu cầu xem xét', fr: ['FR-20', 'FR-21'], path: '/projects/:projectId/review-requests', actors: [CO, { role: 'CREW_LEADER', channels: M, scope: 'PROJECT' }], params: z.object({ projectId: id, view: z.enum(LIST_VIEWS).default(LIST_VIEWS[0]), status: z.enum(REVIEW_STATUSES).optional(), ids: z.string().optional() }), returns: 'reviewRequestRowSchema[] – Cần xử lý: Chờ xét cũ nhất trước; Đã xử lý: Đã xét, Đã rút mới nhất trước; Điều phối viên theo khu vực phụ trách, Tổ trưởng chỉ thấy yêu cầu của Tổ mình trên Mobile; ids lọc theo mã yêu cầu (tổng quan)' }),
  EXCEPTIONS: def({ title: 'Danh sách ngoại lệ', fr: ['FR-24'], path: '/projects/:projectId/exceptions', actors: [PM, CO, { role: 'CREW_LEADER', channels: M, scope: 'PROJECT' }], params: z.object({ projectId: id, view: z.enum(LIST_VIEWS).default('OPEN'), status: z.enum(EXCEPTION_STATUSES).optional(), ids: z.string().optional() }), returns: '{ id, taskId, taskCode, taskName, areaCode, areaName, crewName, requestedByName, requestedAt, status, reason, risk, mitigation, decidedByName, decidedAt, decisionNote, closedAt, closeReason, items[{ kind, description }], stillBlocking[] }[] – mặc định Cần xử lý (cũ nhất trước); Đã xử lý (mới xét nhất trước); Tất cả; ids lọc theo mã ngoại lệ (tổng quan)' }),

  // ---------------------------------------------------------------- QT12, QT13
    INSPECTION_QUEUE: def({ title: 'Hàng chờ kiểm', fr: ['FR-37', 'FR-44'], path: '/projects/:projectId/inspection-queue', actors: [QC, { ...CO, channels: W }], params: z.object({ projectId: id, view: z.enum(LIST_VIEWS).default('OPEN'), areaId: z.coerce.number().int().optional(), requestIds: z.string().optional(), timing: z.enum(POINT_TIMINGS).optional(), type: z.enum(INSPECTION_REQUEST_TYPES).optional() }), returns: 'inspectionQueueRowSchema[] – OPEN: Đang chờ theo mốc trước thi công, thời gian vào hàng, Tạm rời cuối; PROCESSED: Đã kiểm/Đã rút mới nhất trước với kết quả, người kiểm, thời điểm hoặc lý do rút; ALL: nhóm OPEN trước PROCESSED; mặc định OPEN. requestIds dùng cho drill-down FR-44', source: 'inspection_request, inspection, task, area' }),
  INSPECTION_REQUEST: def({ title: 'Mốc cần kiểm', fr: ['FR-38', 'FR-39'], path: '/inspection-requests/:requestId', actors: [{ ...QC, channels: M }], params: z.object({ requestId: id }), returns: '{ request, task, point, criteria[], previousInspection (kèm kết quả tiêu chí, ảnh) | null, fixNote | null }' }),
  INSPECTION: def({ title: 'Lần kiểm', fr: ['FR-38', 'FR-39', 'FR-48'], path: '/inspections/:inspectionId', actors: [PM, CO, QC, TT_TASK], params: z.object({ inspectionId: id }), returns: '{ inspection (kèm isSupplementary để phân biệt kiểm bổ sung với kiểm lại), criteria[{ content, result, defectDescription }], photos[{ url, criterionId, takenAt }], previousInspectionId, linkedIssues[] }' }),
  PHOTO: def({ title: 'Tệp ảnh kiểm', fr: ['FR-38'], path: '/photos/:fileKey', actors: [PM, CO, QC, TT_TASK], params: z.object({ fileKey: z.string() }), returns: 'Tệp ảnh (image/*); kiểm quyền theo Công việc của lần kiểm' }),

  // ---------------------------------------------------------------- QT10
  ISSUES: def({
    title: 'Vướng mắc',
    fr: ['FR-29', 'FR-30', 'FR-31'],
    path: '/projects/:projectId/issues',
    actors: [PM, CO, { ...QC, channels: M }, { role: 'CREW_LEADER', channels: M, scope: 'PROJECT' }],
    params: pageParams.extend({
      projectId: id,
      mine: z.enum(['REPORTED', 'HANDLING']).optional(),
      /** Chế độ danh sách; bỏ trống để giữ hành vi lọc cũ cho các màn hình liên kết. */
      view: z.enum(LIST_VIEWS).optional(),
      status: z.enum(ISSUE_STATUSES).optional(),
      level: z.enum(ISSUE_LEVELS).optional(),
      category: z.enum(ISSUE_CATEGORIES).optional(),
      taskId: z.coerce.number().int().optional(),
        /** Danh sách mã vướng mắc được mở từ số liệu tổng quan (FR-44, GD-10) */
        ids: z.string().optional(),
    }),
    returns: 'issueSchema[] + total; OPEN ưu tiên chặn, quá hạn, ghi cũ; PROCESSED mới đóng trước; ALL gồm cả hai nhóm (Tổ trưởng: chỉ vướng mắc của Công việc Tổ mình hoặc do mình ghi, mình xử lý)',
  }),
  ISSUE: def({ title: 'Chi tiết vướng mắc', fr: ['FR-30', 'FR-31'], path: '/issues/:issueId', actors: [PM, CO, { ...QC, channels: M }, { role: 'CREW_LEADER', channels: M, scope: 'PROJECT' }], params: z.object({ issueId: id }), returns: 'issueSchema + history[] (audit_log của vướng mắc)' }),

  // ---------------------------------------------------------------- QT15
  OVERVIEW: def({
    title: 'Bảng tổng quan dự án',
    fr: ['FR-44'],
    path: '/projects/:projectId/overview',
    actors: STAFF,
    params: z.object({
      projectId: id,
      sectionId: z.coerce.number().int().optional(),
      areaId: z.coerce.number().int().optional(),
      warning: z.enum(['DUE_SOON', 'OVERDUE', 'BEHIND', 'BLOCKING_ISSUE', 'ATTENTION']).optional(),
      myAreasOnly: z.coerce.boolean().optional(),
    }),
      returns: 'Các số liệu cũ kèm strip, actions[{role, type, count, oldest, overThreshold, filter}], behindTasks/readyForInspection, upcoming, areaGrid, quantities, crews, quality; actions gộp theo từng vai trò đang có; mọi số liệu có bộ lọc drill-down (GD-10, #140, #141)',
  }),
  REPORT_PROGRESS: def({ title: 'Báo cáo tiến độ', fr: ['FR-45'], path: '/projects/:projectId/reports/progress', actors: [{ ...PM, channels: W }, CO_W], params: z.object({ ...reportFilters, period: z.enum(['DAY', 'WEEK', 'MONTH']) }), returns: 'DAY: hoạt động trong ngày; WEEK/MONTH: số theo trạng thái, đúng hạn, trễ hạn, PPC từng tuần (ppc())' }),
  REPORT_QUALITY: def({ title: 'Báo cáo chất lượng', fr: ['FR-46'], path: '/projects/:projectId/reports/quality', actors: [{ ...PM, channels: W }, CO_W, QC_W], params: z.object({ ...reportFilters, timing: z.enum(POINT_TIMINGS).optional() }), returns: '{ byCrew[], byWorkType[], waitHours: { avg, max }, failures[{ inspectionId, taskCode, pointName, criterion, defect, crewCode, externalCause }], weekly[] }' }),
  REPORT_ISSUES: def({ title: 'Báo cáo vướng mắc', fr: ['FR-47'], path: '/projects/:projectId/reports/issues', actors: [{ ...PM, channels: W }, CO_W], params: z.object({ ...reportFilters, category: z.enum(ISSUE_CATEGORIES).optional(), level: z.enum(ISSUE_LEVELS).optional(), status: z.enum(ISSUE_STATUSES).optional() }), returns: '{ byCategory, byLevel, byStatus, resolveHours: { avg, max }, overdueOpen[], byLateTask[] }' }),
  AUDIT_LOG: def({
    title: 'Lịch sử thay đổi',
    fr: ['FR-49'],
    path: '/audit-log',
    actors: [ADMIN, { ...PM, channels: W }, CO_W],
    params: pageParams.extend({ projectId: z.coerce.number().int().optional(), objectType: z.string().optional(), objectId: z.string().optional(), actorId: z.coerce.number().int().optional(), action: z.string().optional(), from: isoDate.optional(), to: isoDate.optional() }),
    returns: '{ occurredAt, deviceTime, actorName, actorRole, action, objectType, objectId, changes[{ field, old, new }], reason }[] – Quản trị viên xem lịch sử cấp công ty khi bỏ trống dự án hoặc lịch sử của dự án được chọn; vai trò dự án theo phạm vi được cấp',
  }),
  EXPORT_EXCEL: def({
    title: 'Xuất Excel',
    fr: ['FR-50'],
    path: '/projects/:projectId/exports/:report',
    actors: [{ ...PM, channels: W }, CO_W, QC_W],
    params: z.object({ projectId: id, report: z.enum(['overview', 'tracking', 'progress', 'quality', 'issues', 'daily-logs']) }).passthrough(),
    returns: 'Tệp .xlsx, đúng bộ lọc đang xem; dòng đầu ghi người xuất, thời điểm xuất',
  }),
  EXPORT_INSPECTION_PDF: def({ title: 'Xuất phiếu PDF của một lần kiểm', fr: ['FR-50'], path: '/inspections/:inspectionId/pdf', actors: [{ ...PM, channels: W }, CO_W, QC_W], params: z.object({ inspectionId: id }), returns: 'Tệp .pdf (không ghi chữ "nghiệm thu", RL-12)' }),
  EXPORT_TASK_FORM_PDF: def({
    title: 'Xuất PDF biểu mẫu Công việc',
    fr: ['FR-50'],
    path: '/tasks/:taskId/forms/:form/pdf',
    actors: [PM_W, CO_W, QC_W],
    params: z.object({ taskId: id, form: z.enum(TASK_FORM_PDF_TYPES) }),
    returns: 'Tệp PDF theo mẫu biểu; dữ liệu lấy từ hồ sơ Công việc và lần thao tác gần nhất',
    source: 'task, task_status_history, crew_assignment, checklist_result, crew_report, inspection, issue, progress_update, daily_log, start_exception, review_request',
  }),
} as const;

export type QueryCode = keyof typeof QUERIES;
export type QueryParams<Q extends QueryCode> = z.input<(typeof QUERIES)[Q]['params']>;

/** Kênh hợp lệ của toàn hệ thống (dùng kiểm header X-Channel) */
export const ALL_CHANNELS = CHANNELS;
