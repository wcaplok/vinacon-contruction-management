/**
 * Mã giá trị lưu trong CSDL (CHECK của 001_schema.sql). Không thêm, không đổi tên.
 * Tên hiển thị tiếng Việt ở labels.ts (bảng 4.4 của Đặc tả giao diện).
 */

export const ROLES = ['ADMIN', 'PROJECT_MANAGER', 'COORDINATOR', 'QC', 'CREW_LEADER'] as const;
export type Role = (typeof ROLES)[number];

/** Vai trò trong dự án (project_member.role). Quản trị viên là cờ account.is_admin; Tổ trưởng theo crew_member. */
export const PROJECT_ROLES = ['PROJECT_MANAGER', 'COORDINATOR', 'QC'] as const;
export type ProjectRole = (typeof PROJECT_ROLES)[number];

export const CHANNELS = ['WEB', 'MOBILE'] as const;
export type Channel = (typeof CHANNELS)[number];

/** Chế độ lọc danh sách, chỉ dùng ở API và giao diện, không lưu trong CSDL. */
export const LIST_VIEWS = ['OPEN', 'PROCESSED', 'ALL'] as const;
export type ListView = (typeof LIST_VIEWS)[number];

export const DEVICE_PLATFORMS = ['ANDROID', 'IOS'] as const;
export type DevicePlatform = (typeof DEVICE_PLATFORMS)[number];

export const ACCOUNT_STATUSES = ['ACTIVE', 'LOCKED'] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const SESSION_END_REASONS = ['LOGOUT', 'EXPIRED', 'ACCOUNT_LOCKED', 'PASSWORD_RESET'] as const;
export type SessionEndReason = (typeof SESSION_END_REASONS)[number];

export const CREW_STATUSES = ['ACTIVE', 'INACTIVE'] as const;
export type CrewStatus = (typeof CREW_STATUSES)[number];

export const CREW_MEMBER_ROLES = ['LEADER', 'WORKER'] as const;
export type CrewMemberRole = (typeof CREW_MEMBER_ROLES)[number];

export const PROJECT_STATUSES = ['PREPARING', 'ACTIVE', 'SUSPENDED', 'CLOSED'] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const CATALOG_STATUSES = ['DRAFT', 'PENDING', 'EFFECTIVE', 'SUPERSEDED'] as const;
export type CatalogStatus = (typeof CATALOG_STATUSES)[number];

/** Sáu nhóm checklist điều kiện bắt đầu (FR-14, FR-22) */
export const CHECKLIST_GROUPS = ['SITE', 'MATERIAL', 'LABOR', 'PREDECESSOR', 'DOCUMENT', 'SAFETY'] as const;
export type ChecklistGroup = (typeof CHECKLIST_GROUPS)[number];

export const CHECKLIST_RESULTS = ['PASS', 'NOT_PASS'] as const;
export type ChecklistResult = (typeof CHECKLIST_RESULTS)[number];

export const POINT_TIMINGS = ['BEFORE', 'AFTER'] as const;
export type PointTiming = (typeof POINT_TIMINGS)[number];

/** 11 trạng thái Công việc (SRS 3.6.1) */
export const TASK_STATUSES = [
  'UNASSIGNED',
  'AWAITING_ACCEPTANCE',
  'ACCEPTED',
  'IN_PROGRESS',
  'CONSTRUCTION_DONE',
  'REWORK_REQUIRED',
  'PASSED',
  'CREW_REPORTED',
  'COMPLETED',
  'SUSPENDED',
  'CANCELLED',
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/** Thứ tự vòng đời dùng khi sắp cột Trạng thái trên danh sách Công việc. */
export const TASK_STATUS_LIFECYCLE_ORDER: readonly TaskStatus[] = TASK_STATUSES;
export const PROCESSED_TASK_STATUSES = ['COMPLETED', 'CANCELLED'] as const satisfies readonly TaskStatus[];
export const CREW_REPORTED_TASK_STATUS = 'CREW_REPORTED' as const satisfies TaskStatus;

export const TASK_TRACKING_SORT_FIELDS = ['CODE', 'NAME', 'AREA', 'CREW', 'STATUS', 'START_DATE', 'DUE_DATE'] as const;
export type TaskTrackingSortField = (typeof TASK_TRACKING_SORT_FIELDS)[number];

/** Bộ lọc lý do suy ra từ dữ liệu sức khỏe Công việc; không lưu trong CSDL. */
export const TASK_TRACKING_REASON_FILTERS = [
  'BLOCKING_ISSUE', 'EXCEPTION_PENDING', 'START_CONDITION', 'NOT_ACCEPTED', 'NOT_ASSIGNED', 'REWORK', 'STALE', 'UNKNOWN',
] as const;
export type TaskTrackingReasonFilter = (typeof TASK_TRACKING_REASON_FILTERS)[number];

/** Các nguyên nhân chi tiết do truy vấn sức khỏe suy ra; không phải trạng thái Công việc. */
export const TASK_HEALTH_REASON_TYPES = [
  'BLOCKING_ISSUE', 'EXCEPTION_PENDING', 'PRE_INSPECTION_PENDING', 'PREDECESSOR_NOT_DONE', 'CHECKLIST_NOT_MET',
  'NOT_ACCEPTED', 'NOT_ASSIGNED', 'REWORK', 'STALE', 'UNKNOWN',
] as const;
export type TaskHealthReasonType = (typeof TASK_HEALTH_REASON_TYPES)[number];

export const CREW_TASK_GROUPS = [
  'NEEDS_FIX', 'NEEDS_ACCEPTANCE', 'NEEDS_REPORT', 'PREPARE_START', 'IN_PROGRESS', 'WAITING', 'SUSPENDED',
] as const;
export type CrewTaskGroup = (typeof CREW_TASK_GROUPS)[number];
export const CREW_TASK_GROUP_STATUSES: Record<CrewTaskGroup, readonly TaskStatus[]> = {
  NEEDS_FIX: ['REWORK_REQUIRED'],
  NEEDS_ACCEPTANCE: ['AWAITING_ACCEPTANCE'],
  NEEDS_REPORT: ['PASSED'],
  PREPARE_START: ['ACCEPTED'],
  IN_PROGRESS: ['IN_PROGRESS'],
  WAITING: ['CONSTRUCTION_DONE', 'CREW_REPORTED'],
  SUSPENDED: ['SUSPENDED'],
};

/** Mã thao tác chuyển trạng thái (task_transition_rule.action, task_status_history.action) */
export const TASK_TRANSITION_ACTIONS = [
  'CREATE',
  'ASSIGN',
  'ACCEPT',
  'REVOKE',
  'START',
  'REPORT_DONE',
  'WITHDRAW_DONE',
  'INSPECT_PASS',
  'INSPECT_FAIL',
  'REPORT_FIXED',
  'SUBMIT_REPORT',
  'REQUEST_REVISION',
  'CONFIRM_COMPLETE',
  'REOPEN',
  'SUSPEND',
  'RESUME',
  'CANCEL',
] as const;
export type TaskTransitionAction = (typeof TASK_TRANSITION_ACTIONS)[number];

export const PROGRESS_STEPS = ['P25', 'P50', 'P75', 'NEAR_DONE'] as const;
export type ProgressStep = (typeof PROGRESS_STEPS)[number];
export const PROGRESS_STEP_PERCENT = { P25: 25, P50: 50, P75: 75, NEAR_DONE: 90 } as const satisfies Record<ProgressStep, number>;
export const BEHIND_THRESHOLD = 25;
export const UPCOMING_DAYS = 3;

/** Loại lý do mở lại (FR-43); lưu ở task_status_history.reason dạng "loại: mô tả" */
export const REOPEN_REASON_TYPES = ['LATE_DEFECT', 'LAB_FAILED', 'OTHER'] as const;
export type ReopenReasonType = (typeof REOPEN_REASON_TYPES)[number];

export const REVIEW_REASONS = ['SHORT_STAFFED', 'OVERLOADED', 'BUSY_ELSEWHERE', 'OTHER'] as const;
export type ReviewReason = (typeof REVIEW_REASONS)[number];

export const REVIEW_PROPOSALS = ['RESCHEDULE', 'CHANGE_CREW'] as const;
export type ReviewProposal = (typeof REVIEW_PROPOSALS)[number];

export const REVIEW_DECISIONS = ['KEEP', 'RESCHEDULE', 'REVOKE'] as const;
export type ReviewDecision = (typeof REVIEW_DECISIONS)[number];

export const REVIEW_STATUSES = ['PENDING', 'DECIDED', 'WITHDRAWN'] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

export const EXCEPTION_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN', 'EXPIRED'] as const;
export type ExceptionStatus = (typeof EXCEPTION_STATUSES)[number];

export const INSPECTION_REQUEST_TYPES = ['BEFORE', 'AFTER', 'REINSPECT'] as const;
export type InspectionRequestType = (typeof INSPECTION_REQUEST_TYPES)[number];

export const INSPECTION_REQUEST_STATUSES = ['WAITING', 'ON_HOLD', 'INSPECTED', 'WITHDRAWN'] as const;
export type InspectionRequestStatus = (typeof INSPECTION_REQUEST_STATUSES)[number];
export const INSPECTION_QUEUE_STATUS = {
  WAITING: 'WAITING',
  ON_HOLD: 'ON_HOLD',
  INSPECTED: 'INSPECTED',
  WITHDRAWN: 'WITHDRAWN',
} as const satisfies Record<string, InspectionRequestStatus>;
export const INSPECTION_QUEUE_STATUSES = [INSPECTION_QUEUE_STATUS.WAITING, INSPECTION_QUEUE_STATUS.ON_HOLD] as const;
export const INSPECTION_QUEUE_PROCESSED_STATUSES = [INSPECTION_QUEUE_STATUS.INSPECTED, INSPECTION_QUEUE_STATUS.WITHDRAWN] as const;

export const CONCLUSIONS = ['PASS', 'FAIL'] as const;
export type Conclusion = (typeof CONCLUSIONS)[number];

export const APPLY_STATUSES = ['APPLIED', 'HELD', 'NOT_APPLIED'] as const;
export type ApplyStatus = (typeof APPLY_STATUSES)[number];

export const ISSUE_CATEGORIES = [
  'MATERIAL',
  'SITE',
  'LABOR',
  'WEATHER',
  'EQUIPMENT',
  'DRAWING',
  'OTHER_CONTRACTOR',
  'SAFETY',
  'OTHER',
] as const;
export type IssueCategory = (typeof ISSUE_CATEGORIES)[number];

/** Cấp xử lý vướng mắc, thứ tự từ thấp lên cao (FR-32: Trong Tổ → Điều phối → Dự án) */
export const ISSUE_LEVELS = ['CREW', 'COORDINATION', 'PROJECT'] as const;
export type IssueLevel = (typeof ISSUE_LEVELS)[number];

export const ISSUE_STATUSES = ['NEW', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'] as const;
export type IssueStatus = (typeof ISSUE_STATUSES)[number];

/** Loại kết quả của start_blockers, complete_blockers, pass_blockers trong CSDL */
export const BLOCKER_KINDS = [
  'CHECKLIST',
  'PREDECESSOR',
  'BEFORE_POINT',
  'OPEN_ISSUE',
  'SUPPLEMENTARY_REQUEST',
  'SELF_CONFIRM',
  'AFTER_POINT',
] as const;
export type BlockerKind = (typeof BLOCKER_KINDS)[number];

/** Ngưỡng của dự án (project_threshold, FR-15) */
export const THRESHOLD_KEYS = [
  'acceptanceWaitHours',
  'dueSoonDays',
  'issueResolveHours',
  'reviewWaitHours',
  'inspectionWaitHours',
  'consecutiveFailLimit',
  'staleProgressDays',
] as const;
export type ThresholdKey = (typeof THRESHOLD_KEYS)[number];

export const DEFAULT_THRESHOLDS: Record<ThresholdKey, number> = {
  acceptanceWaitHours: 24,
  dueSoonDays: 2,
  issueResolveHours: 48,
  reviewWaitHours: 24,
  inspectionWaitHours: 24,
  consecutiveFailLimit: 3,
  staleProgressDays: 2,
};
