/**
 * Dạng dữ liệu trả về của các truy vấn chính. Máy chủ trả đúng các khóa này (camelCase), ngày yyyy-mm-dd,
 * thời điểm ISO 8601 có múi giờ. Ứng dụng định dạng hiển thị (dd/mm/yyyy, dấu phẩy thập phân) khi vẽ.
 */
import { z } from 'zod';
import {
  APPLY_STATUSES,
  CATALOG_STATUSES,
  CHECKLIST_GROUPS,
  CONCLUSIONS,
  EXCEPTION_STATUSES,
  INSPECTION_REQUEST_STATUSES,
  INSPECTION_REQUEST_TYPES,
  ISSUE_CATEGORIES,
  ISSUE_LEVELS,
  ISSUE_STATUSES,
  POINT_TIMINGS,
  PROGRESS_STEPS,
  PROJECT_STATUSES,
  REVIEW_PROPOSALS,
  REVIEW_REASONS,
  REVIEW_DECISIONS,
  REVIEW_STATUSES,
  ROLES,
  TASK_STATUSES,
  TASK_HEALTH_REASON_TYPES,
} from './enums';
import { blockerSchema } from './errors';
import { TASK_ACTIONS } from './task-actions';

const date = z.string();
const dateTime = z.string();

export const projectSummarySchema = z.object({
  id: z.number(),
  code: z.string(),
  name: z.string(),
  status: z.enum(PROJECT_STATUSES),
  /** Vai trò hiệu lực của người dùng trong dự án; CREW_LEADER khi Tổ của họ đang tham gia */
  roles: z.array(z.enum(ROLES)),
  /** Tổ mà người dùng là Tổ trưởng trong dự án này */
  crewIds: z.array(z.number()),
  /** Khu vực phụ trách khi là Điều phối viên */
  areaIds: z.array(z.number()),
});

export const meSchema = z.object({
  accountId: z.number(),
  fullName: z.string(),
  phone: z.string(),
  jobTitle: z.string().nullable().default(null),
  isAdmin: z.boolean(),
  mustChangePassword: z.boolean(),
  channel: z.enum(['WEB', 'MOBILE']),
  projects: z.array(projectSummarySchema),
});
export type MeDto = z.infer<typeof meSchema>;

export const allowedActionSchema = z.object({
  action: z.enum(TASK_ACTIONS),
  label: z.string(),
  command: z.string().nullable(),
  screen: z.string().nullable(),
  primary: z.boolean(),
  enabled: z.boolean(),
  /** Lý do khóa hiện ngay cạnh nút (GD-04) */
  disabledReason: z.string().nullable(),
  blockers: z.array(blockerSchema),
});
export type AllowedAction = z.infer<typeof allowedActionSchema>;

export const taskWarningsSchema = z.object({
  dueSoon: z.boolean(),
  overdue: z.boolean(),
  blockingIssue: z.object({ content: z.string(), daysOpen: z.number() }).nullable(),
  /** Các lý do Cần chú ý (TP-08) */
  attention: z.array(z.enum(['ACCEPTANCE_OVERDUE', 'INSPECTION_WAIT_OVERDUE', 'CONSECUTIVE_FAIL'])),
});

export const taskHealthReasonSchema = z.object({
  type: z.enum(TASK_HEALTH_REASON_TYPES),
  category: z.enum(ISSUE_CATEGORIES).optional(),
  content: z.string().optional(),
  openDays: z.number().optional(),
  handlerName: z.string().nullable().optional(),
  waitHours: z.number().optional(),
  checklistGroups: z.array(z.string()).optional(),
  reworkCount: z.number().optional(),
  criterion: z.string().nullable().optional(),
});

/** TP-03 Thẻ Công việc; cũng là một dòng của bảng theo dõi (MH-W13, MH-M17) */
export const taskCardSchema = z.object({
  id: z.number(),
  code: z.string(),
  name: z.string(),
  areaId: z.number(),
  areaCode: z.string(),
  areaName: z.string(),
  sectionId: z.number(),
  workTypeId: z.number(),
  crewId: z.number().nullable(),
  crewName: z.string().nullable(),
  status: z.enum(TASK_STATUSES),
  /** Ngoại lệ gần nhất gắn với phân công hiện tại; chỉ có trong thẻ của Tổ trưởng */
  exceptionStatus: z.enum(EXCEPTION_STATUSES).nullable().optional(),
  plannedStartDate: date,
  /** Hạn hiệu lực (GD-14) */
  effectiveDueDate: date,
  dueDate: date,
  suspendedDays: z.number(),
  progressStep: z.enum(PROGRESS_STEPS).nullable(),
  cumulativeQuantity: z.number(),
  plannedQuantity: z.number().nullable(),
  unit: z.string().nullable(),
  warnings: taskWarningsSchema,
  /** Sức khỏe Công việc từ v_task_health; dùng chung cho MH-W13, MH-M17 và Tổng quan. */
  health: z.object({
    actualPercent: z.number().nullable(),
    plannedPercent: z.number().nullable(),
    progressLabel: z.enum(['OVERDUE', 'BEHIND', 'DUE_SOON', 'ON_TRACK']),
    lateStart: z.boolean(),
    isStale: z.boolean(),
    reworkCount: z.number(),
    behindSince: date.nullable(),
  }).optional(),
  /** Các chỉ số sức khỏe và lý do giống MH-W21/MH-M16, truy vấn từ máy chủ. */
  actualPercent: z.number().nullable().optional(),
  plannedPercent: z.number().nullable().optional(),
  progressLabel: z.enum(['OVERDUE', 'BEHIND', 'DUE_SOON', 'ON_TRACK']).optional(),
  lateStart: z.boolean().optional(),
  isStale: z.boolean().optional(),
  reason: taskHealthReasonSchema.nullable().optional(),
  otherReasons: z.array(taskHealthReasonSchema).optional(),
  /** Ở Yêu cầu làm lại: tiêu chí và mô tả lỗi đầu tiên của lần kiểm Không đạt gần nhất */
  firstDefect: z.object({ inspectionId: z.number(), criterion: z.string(), description: z.string() }).nullable(),
  /** Ở Tạm dừng: lý do dừng */
  suspendReason: z.string().nullable(),
  /** Chữ thay nút chính (CREW_CARD_NOTE) */
  cardNote: z.string().nullable(),
  /** Chỉ có ở truy vấn MY_CREW_TASKS (thẻ của Tổ trưởng) */
  actions: z.array(allowedActionSchema).optional(),
});
export type TaskCardDto = z.infer<typeof taskCardSchema>;

export const checklistRowSchema = z.object({
  itemId: z.number(),
  group: z.enum(CHECKLIST_GROUPS),
  content: z.string(),
  isMandatory: z.boolean(),
  result: z.enum(['PASS', 'NOT_PASS']).nullable(),
  waived: z.boolean(),
  note: z.string().nullable(),
  recordedAt: dateTime.nullable(),
});

export const inspectionSummarySchema = z.object({
  id: z.number(),
  pointId: z.number(),
  conclusion: z.enum(CONCLUSIONS),
  applyStatus: z.enum(APPLY_STATUSES),
  isSupplementary: z.boolean(),
  inspectorName: z.string(),
  recordedAt: dateTime,
  receivedAt: dateTime,
  previousInspectionId: z.number().nullable(),
  /** Số ảnh kiểm của lần kiểm (FR-38); 0 khi lần kiểm không có ảnh. */
  photoCount: z.number(),
});

export const pointRowSchema = z.object({
  id: z.number(),
  name: z.string(),
  timing: z.enum(POINT_TIMINGS),
  criteria: z.array(z.object({ id: z.number(), content: z.string(), methodTolerance: z.string().nullable() })),
  latestConclusion: z.enum(CONCLUSIONS).nullable(),
  waitingRequest: z
    .object({ id: z.number(), type: z.enum(INSPECTION_REQUEST_TYPES), isSupplementary: z.boolean(), status: z.enum(INSPECTION_REQUEST_STATUSES), queuedAt: dateTime })
    .nullable(),
  inspections: z.array(inspectionSummarySchema),
});

export const startExceptionItemSchema = z.object({
  kind: z.enum(['CHECKLIST', 'PREDECESSOR']),
  refId: z.number(),
  description: z.string(),
});

export const taskExceptionSchema = z.object({
  id: z.number(),
  status: z.enum(EXCEPTION_STATUSES),
  requestedByName: z.string(),
  requestedAt: dateTime,
  reason: z.string(),
  risk: z.string(),
  mitigation: z.string(),
  decidedByName: z.string().nullable(),
  decidedAt: dateTime.nullable(),
  decisionNote: z.string().nullable(),
  closedAt: dateTime.nullable(),
  closeReason: z.string().nullable(),
  items: z.array(startExceptionItemSchema),
  stillBlocking: z.array(blockerSchema),
});

export const progressUpdateRowSchema = z.object({
  id: z.number(),
  step: z.enum(PROGRESS_STEPS),
  quantityToday: z.number().nullable(),
  cumulativeQuantity: z.number(),
  applied: z.boolean(),
  recordedByName: z.string(),
  recordedAt: dateTime,
  receivedAt: dateTime,
});

export const dailyLogRowSchema = z.object({
  id: z.number(),
  correctsLogId: z.number().nullable(),
  logDate: date,
  content: z.string(),
  workerCount: z.number().nullable(),
  applied: z.boolean(),
  recordedByName: z.string(),
  recordedAt: dateTime,
  receivedAt: dateTime,
});

export const taskDetailSchema = taskCardSchema.extend({
  projectId: z.number(),
  description: z.string().nullable(),
  technicalRequirements: z.string().nullable(),
  referenceDocuments: z.string().nullable(),
  workTypeCode: z.string(),
  workTypeName: z.string(),
  catalogVersionNo: z.number(),
  assignment: z
    .object({
      id: z.number(),
      crewId: z.number(),
      crewName: z.string(),
      leaderName: z.string().nullable(),
      assignedByName: z.string(),
      assignedAt: dateTime,
      acceptedByName: z.string().nullable(),
      acceptedAt: dateTime.nullable(),
    })
    .nullable(),
  everAssigned: z.boolean(),
  predecessors: z.array(z.object({ id: z.number(), code: z.string(), name: z.string(), status: z.enum(TASK_STATUSES) })),
  checklist: z.array(checklistRowSchema),
  points: z.array(pointRowSchema),
  progressUpdates: z.array(progressUpdateRowSchema),
  dailyLogs: z.array(dailyLogRowSchema),
  pendingReview: z.object({ id: z.number(), reasonCode: z.enum(REVIEW_REASONS), proposal: z.enum(REVIEW_PROPOSALS).nullable(), note: z.string().nullable(), requestedAt: dateTime }).nullable(),
  exceptions: z.array(taskExceptionSchema),
  openIssueCount: z.number(),
  latestCrewReport: z
    .object({ id: z.number(), submissionNo: z.number(), summary: z.string(), hasBacklog: z.boolean(), backlogNote: z.string().nullable(), isProxy: z.boolean(), revisionReason: z.string().nullable() })
    .nullable(),
  allowedActions: z.array(allowedActionSchema),
});
export type TaskDetailDto = z.infer<typeof taskDetailSchema>;

/** TP-07 Dòng thời gian (FR-48); mục ghi khi mất kết nối có cả deviceTime và receivedAt */
export const timelineItemSchema = z.object({
  at: dateTime,
  deviceTime: dateTime.nullable(),
  receivedAt: dateTime.nullable(),
  actorName: z.string(),
  actorRole: z.string().nullable(),
  kind: z.enum(['STATUS', 'ASSIGNMENT', 'CHECKLIST', 'EXCEPTION', 'REVIEW', 'PROGRESS', 'LOG', 'INSPECTION', 'ISSUE', 'CREW_REPORT', 'CHANGE']),
  title: z.string(),
  reason: z.string().nullable(),
  refId: z.number().nullable(),
});

/** Số lượng hai nhóm trạng thái sau khi áp dụng các bộ lọc còn lại. */
export const listViewCountsSchema = z.object({
  open: z.number().int().nonnegative(),
  processed: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
});
export type ListViewCounts = z.infer<typeof listViewCountsSchema>;
export type TimelineItem = z.infer<typeof timelineItemSchema>;

export const inspectionQueueRowSchema = z.object({
  requestId: z.number(),
  taskId: z.number(),
  taskCode: z.string(),
  taskName: z.string(),
  areaCode: z.string(),
  areaName: z.string(),
  crewCode: z.string().nullable(),
  crewName: z.string().nullable(),
  pointName: z.string(),
  timing: z.enum(POINT_TIMINGS),
  requestType: z.enum(INSPECTION_REQUEST_TYPES),
  isSupplementary: z.boolean(),
  queuedAt: dateTime,
  closedAt: dateTime.nullable(),
  waitingHours: z.number(),
  overdue: z.boolean(),
  status: z.enum(INSPECTION_REQUEST_STATUSES),
  inspectionId: z.number().nullable(),
  conclusion: z.enum(CONCLUSIONS).nullable(),
  inspectorName: z.string().nullable(),
  recordedAt: dateTime.nullable(),
  withdrawReason: z.string().nullable(),
});

export const issueSchema = z.object({
  id: z.number(),
  taskId: z.number(),
  taskCode: z.string(),
  category: z.enum(ISSUE_CATEGORIES),
  level: z.enum(ISSUE_LEVELS),
  status: z.enum(ISSUE_STATUSES),
  content: z.string(),
  isBlocking: z.boolean(),
  reporterId: z.number(),
  reporterName: z.string(),
  handlerId: z.number(),
  handlerName: z.string(),
  resolution: z.string().nullable(),
  externalCause: z.boolean().nullable(),
  inspectionId: z.number().nullable(),
  checklistItemId: z.number().nullable(),
  escalationCount: z.number(),
  /** Thời điểm người xử lý hiện tại bắt đầu giữ ở cấp hiện tại (FR-32). */
  handlerSince: dateTime,
  recordedAt: dateTime,
  receivedAt: dateTime,
  resolvedAt: dateTime.nullable(),
  closedAt: dateTime.nullable(),
  /** Nút cho người xem: ACCEPT, ESCALATE, RESOLVE, CLOSE, REJECT, MARK_EXTERNAL */
  allowedActions: z.array(z.enum(['ACCEPT', 'ESCALATE', 'RESOLVE', 'CLOSE', 'REJECT', 'MARK_EXTERNAL'])),
});
export type IssueDto = z.infer<typeof issueSchema>;

export const notificationSchema = z.object({
  id: z.number(),
  projectId: z.number().nullable(),
  projectName: z.string().nullable(),
  content: z.string(),
  objectType: z.string(),
  objectId: z.number(),
  createdAt: dateTime,
  readAt: dateTime.nullable(),
  /** Màn hình mở khi chạm, theo kênh hiện tại; null = chỉ hiện nội dung (GD-11) */
  target: z.object({ screen: z.string(), params: z.record(z.string(), z.union([z.string(), z.number()])) }).nullable(),
});
export type NotificationDto = z.infer<typeof notificationSchema>;

export const catalogVersionSchema = z.object({
  id: z.number(),
  workTypeId: z.number(),
  versionNo: z.number(),
  status: z.enum(CATALOG_STATUSES),
  changeNote: z.string().nullable(),
  returnReason: z.string().nullable(),
  checklistItems: z.array(z.object({ id: z.number(), group: z.enum(CHECKLIST_GROUPS), content: z.string(), isMandatory: z.boolean() })),
  inspectionPoints: z.array(
    z.object({ id: z.number(), name: z.string(), timing: z.enum(POINT_TIMINGS), criteria: z.array(z.object({ id: z.number(), content: z.string(), methodTolerance: z.string().nullable() })) }),
  ),
});

export const reviewRequestRowSchema = z.object({
  id: z.number(),
  taskId: z.number(),
  taskCode: z.string(),
  taskName: z.string(),
  crewName: z.string(),
  requestedByName: z.string(),
  reasonCode: z.enum(REVIEW_REASONS),
  proposal: z.enum(['RESCHEDULE', 'CHANGE_CREW']).nullable(),
  note: z.string().nullable(),
  status: z.enum(REVIEW_STATUSES),
  decision: z.enum(REVIEW_DECISIONS).nullable(),
  response: z.string().nullable(),
  decidedByName: z.string().nullable(),
  decidedAt: dateTime.nullable(),
  withdrawnAt: dateTime.nullable(),
  withdrawReason: z.string().nullable(),
  requestedAt: dateTime,
  overdue: z.boolean(),
});

/** Kết quả của mọi lệnh thành công */
export const commandResultSchema = z.object({
  ok: z.literal(true),
  /** id đối tượng chính vừa tạo hoặc đổi */
  id: z.number().nullable(),
  /** FR-53: kết quả áp dụng của thao tác ghi khi mất kết nối */
  applied: z.enum(['APPLIED', 'HELD', 'NOT_APPLIED']).optional(),
  notAppliedReason: z.string().optional(),
  /** Gửi lại cùng clientUuid: máy chủ đã nhận trước đó */
  duplicate: z.boolean().optional(),
  /** Dữ liệu thêm theo lệnh (mật khẩu tạm, danh sách việc đang giữ, Công việc phụ thuộc…) */
  data: z.record(z.string(), z.unknown()).optional(),
});
export type CommandResult = z.infer<typeof commandResultSchema>;
