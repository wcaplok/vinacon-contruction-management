/**
 * Bảng 4.1 của Đặc tả giao diện: nút nào hiện trên một Công việc, theo trạng thái, vai trò, kênh.
 * Máy chủ dùng bảng này để tính `allowedActions` trả về trong chi tiết Công việc (docs/05).
 * Giao diện KHÔNG tự suy luận nút; chỉ vẽ `allowedActions`.
 */
import type { Channel, Role, TaskStatus } from './enums';
import type { CommandCode } from './commands';

export const TASK_ACTIONS = [
  // Điều phối viên
  'ASSIGN',
  'EDIT_DRAFT',
  'DELETE',
  'CHANGE_PLAN',
  'SET_PREDECESSORS',
  'CLONE',
  'REVOKE',
  'REVIEW_DECIDE',
  'SUSPEND',
  'RESUME',
  'SUBMIT_REPORT_PROXY',
  'CONFIRM_COMPLETE',
  'REQUEST_REVISION',
  'REQUEST_SUPPLEMENTARY',
  // Quản lý dự án
  'EXCEPTION_DECIDE',
  'CANCEL',
  'REOPEN',
  // Tổ trưởng
  'ACCEPT',
  'START',
  'CHECKLIST',
  'REQUEST_INSPECTION',
  'WITHDRAW_INSPECTION_REQUEST',
  'UPDATE_PROGRESS',
  'REPORT_DONE',
  'WITHDRAW_DONE',
  'REPORT_FIXED',
  'VIEW_DEFECTS',
  'SUBMIT_REPORT',
  'REVIEW_REQUEST',
  'REVIEW_WITHDRAW',
  // Tổ trưởng, Điều phối viên
  'EXCEPTION_REQUEST',
  'EXCEPTION_WITHDRAW',
  // QC
  'INSPECT',
  // Nhiều vai trò
  'WRITE_LOG',
  'CREATE_ISSUE',
] as const;
export type TaskAction = (typeof TASK_ACTIONS)[number];

/**
 * Điều kiện máy chủ xét cho từng Công việc. Mỗi mã cài đặt đúng một lần ở apps/api/src/services/task-actions.ts.
 * visibleIf sai thì ẩn nút; enabledIf sai thì hiện nút khóa kèm lý do (GD-04, GD-08).
 */
export const TASK_ACTION_CONDITIONS = {
  NEVER_ASSIGNED: 'Công việc chưa từng giao Tổ',
  EVER_ASSIGNED: 'Công việc đã từng giao Tổ',
  PROJECT_ACTIVE: 'Dự án Đang thực hiện',
  PROJECT_NOT_CLOSED: 'Dự án chưa Đã kết thúc',
  HAS_PENDING_REVIEW: 'Có yêu cầu xem xét Chờ xét',
  NO_PENDING_REVIEW: 'Không có yêu cầu xem xét Chờ xét',
  NO_PENDING_EXCEPTION: 'Không có ngoại lệ Chờ duyệt',
  HAS_PENDING_EXCEPTION: 'Có ngoại lệ Chờ duyệt',
  HAS_REQUESTABLE_BEFORE_POINT: 'Có mốc trước thi công chưa Đạt và chưa có yêu cầu đang chờ',
  HAS_WAITING_BEFORE_REQUEST: 'Có yêu cầu kiểm mốc trước thi công đang chờ',
  HAS_WAITING_REQUEST: 'Có yêu cầu kiểm đang chờ (trước thi công, sau thi công, kiểm lại hoặc kiểm bổ sung)',
  WITHDRAW_DONE_ALLOWED: 'QC chưa ghi lần kiểm nào sau lần báo Thi công xong và Công việc không do mở lại',
  REOPENED_AND_CREW_GONE: 'Công việc được mở lại mà Tổ cũ đã rút khỏi dự án hoặc Ngừng hoạt động',
  CREW_STILL_PRESENT: 'Tổ đang giữ Công việc còn trong dự án và Hoạt động',
  NOT_OWN_CREW: 'Người thao tác không phải Tổ trưởng của Tổ thực hiện (RL-05)',
  START_READY: 'Đủ điều kiện bắt đầu (start_blockers rỗng)',
  COMPLETE_READY: 'Đủ điều kiện xác nhận Hoàn tất (complete_blockers rỗng)',
  AREA_HAS_COORDINATOR: 'Khu vực còn Điều phối viên phụ trách',
} as const;
export type TaskActionCondition = keyof typeof TASK_ACTION_CONDITIONS;

export interface TaskActionRule {
  action: TaskAction;
  /** Tên nút đúng bảng 4.2 */
  label: string;
  roles: Role[];
  channels: Channel[];
  statuses: TaskStatus[];
  /** Nút chính trên thẻ Công việc (GD-01); mỗi trạng thái của mỗi vai trò tối đa một nút chính */
  primary?: boolean;
  /** Lệnh API mà nút gọi; null = nút điều hướng sang màn hình khác */
  command: CommandCode | null;
  /** Màn hình mở ra khi bấm (mã MH), nếu có */
  screen?: string;
  visibleIf?: TaskActionCondition[];
  enabledIf?: TaskActionCondition[];
}

const W: Channel[] = ['WEB'];
const M: Channel[] = ['MOBILE'];
const WM: Channel[] = ['WEB', 'MOBILE'];
const NOT_CLOSED: TaskStatus[] = [
  'UNASSIGNED',
  'AWAITING_ACCEPTANCE',
  'ACCEPTED',
  'IN_PROGRESS',
  'CONSTRUCTION_DONE',
  'REWORK_REQUIRED',
  'PASSED',
  'CREW_REPORTED',
  'SUSPENDED',
];
const CREW_VISIBLE_OPEN: TaskStatus[] = NOT_CLOSED.filter((s) => s !== 'UNASSIGNED');
const HELD_BY_CREW: TaskStatus[] = ['AWAITING_ACCEPTANCE', 'ACCEPTED', 'IN_PROGRESS', 'REWORK_REQUIRED'];

export const TASK_ACTION_RULES: readonly TaskActionRule[] = [
  // ---- Điều phối viên (khu vực phụ trách)
  { action: 'ASSIGN', label: 'Giao Tổ', roles: ['COORDINATOR'], channels: W, statuses: ['UNASSIGNED'], command: 'TASK_ASSIGN', screen: 'MH-W15', enabledIf: ['PROJECT_ACTIVE'] },
  { action: 'EDIT_DRAFT', label: 'Sửa', roles: ['COORDINATOR'], channels: W, statuses: ['UNASSIGNED'], command: 'TASK_UPDATE_DRAFT', screen: 'MH-W14', visibleIf: ['NEVER_ASSIGNED'] },
  { action: 'DELETE', label: 'Xóa', roles: ['COORDINATOR'], channels: W, statuses: ['UNASSIGNED'], command: 'TASK_DELETE', visibleIf: ['NEVER_ASSIGNED'] },
  {
    action: 'CHANGE_PLAN',
    label: 'Đổi lịch, hạn, nội dung',
    roles: ['COORDINATOR'],
    channels: W,
    statuses: NOT_CLOSED,
    command: 'TASK_CHANGE_PLAN',
    visibleIf: ['EVER_ASSIGNED'],
  },
  { action: 'SET_PREDECESSORS', label: 'Việc tiền nhiệm', roles: ['COORDINATOR'], channels: W, statuses: ['UNASSIGNED', 'AWAITING_ACCEPTANCE', 'ACCEPTED'], command: 'TASK_SET_PREDECESSORS', screen: 'MH-W14' },
  { action: 'CLONE', label: 'Nhân bản', roles: ['COORDINATOR'], channels: W, statuses: [...NOT_CLOSED, 'COMPLETED', 'CANCELLED'], command: 'TASK_CLONE', screen: 'MH-W14' },
  { action: 'REVOKE', label: 'Thu hồi', roles: ['COORDINATOR'], channels: W, statuses: HELD_BY_CREW, command: 'TASK_REVOKE' },
  {
    action: 'REVIEW_DECIDE',
    label: 'Xét yêu cầu xem xét',
    roles: ['COORDINATOR'],
    channels: WM,
    statuses: HELD_BY_CREW,
    command: 'REVIEW_REQUEST_DECIDE',
    screen: 'MH-W17',
    visibleIf: ['HAS_PENDING_REVIEW'],
  },
  {
    action: 'SUSPEND',
    label: 'Tạm dừng',
    roles: ['COORDINATOR'],
    channels: WM,
    statuses: ['AWAITING_ACCEPTANCE', 'ACCEPTED', 'IN_PROGRESS', 'CONSTRUCTION_DONE', 'REWORK_REQUIRED'],
    command: 'TASK_SUSPEND',
  },
  { action: 'RESUME', label: 'Tiếp tục', roles: ['COORDINATOR'], channels: WM, statuses: ['SUSPENDED'], command: 'TASK_RESUME' },
  {
    action: 'SUBMIT_REPORT_PROXY',
    label: 'Gửi báo cáo thay',
    roles: ['COORDINATOR'],
    channels: WM,
    statuses: ['PASSED'],
    command: 'CREW_REPORT_SUBMIT',
    screen: 'MH-M08',
    visibleIf: ['REOPENED_AND_CREW_GONE'],
  },
  {
    action: 'CONFIRM_COMPLETE',
    label: 'Xác nhận Hoàn tất',
    roles: ['COORDINATOR'],
    channels: WM,
    statuses: ['CREW_REPORTED'],
    primary: true,
    command: 'TASK_CONFIRM_COMPLETE',
    enabledIf: ['NOT_OWN_CREW', 'COMPLETE_READY'],
  },
  { action: 'REQUEST_REVISION', label: 'Yêu cầu xem lại', roles: ['COORDINATOR'], channels: WM, statuses: ['CREW_REPORTED'], command: 'TASK_REQUEST_REVISION' },
  {
    action: 'REQUEST_SUPPLEMENTARY',
    label: 'Yêu cầu kiểm bổ sung',
    roles: ['COORDINATOR'],
    channels: WM,
    statuses: ['CREW_REPORTED'],
    command: 'INSPECTION_REQUEST_SUPPLEMENTARY',
  },
  // ---- Quản lý dự án
  {
    action: 'EXCEPTION_DECIDE',
    label: 'Duyệt, Không duyệt ngoại lệ',
    roles: ['PROJECT_MANAGER'],
    channels: WM,
    statuses: ['AWAITING_ACCEPTANCE', 'ACCEPTED'],
    command: 'EXCEPTION_DECIDE',
    screen: 'MH-W18',
    visibleIf: ['HAS_PENDING_EXCEPTION'],
  },
  { action: 'CANCEL', label: 'Hủy Công việc', roles: ['PROJECT_MANAGER'], channels: W, statuses: NOT_CLOSED, command: 'TASK_CANCEL' },
  {
    action: 'REOPEN',
    label: 'Mở lại',
    roles: ['PROJECT_MANAGER'],
    channels: W,
    statuses: ['COMPLETED'],
    command: 'TASK_REOPEN',
    enabledIf: ['PROJECT_NOT_CLOSED', 'AREA_HAS_COORDINATOR'],
  },
  // ---- Tổ trưởng (chỉ Mobile)
  { action: 'ACCEPT', label: 'Tiếp nhận', roles: ['CREW_LEADER'], channels: M, statuses: ['AWAITING_ACCEPTANCE'], primary: true, command: 'TASK_ACCEPT' },
  { action: 'START', label: 'Bắt đầu', roles: ['CREW_LEADER'], channels: M, statuses: ['ACCEPTED'], primary: true, command: 'TASK_START', enabledIf: ['START_READY'] },
  { action: 'CHECKLIST', label: 'Rà điều kiện', roles: ['CREW_LEADER'], channels: M, statuses: ['ACCEPTED'], command: null, screen: 'MH-M03' },
  {
    action: 'REQUEST_INSPECTION',
    label: 'Yêu cầu kiểm mốc',
    roles: ['CREW_LEADER'],
    channels: M,
    statuses: ['ACCEPTED'],
    command: 'INSPECTION_REQUEST_BEFORE',
    screen: 'MH-M03',
    visibleIf: ['HAS_REQUESTABLE_BEFORE_POINT'],
  },
  {
    action: 'WITHDRAW_INSPECTION_REQUEST',
    label: 'Rút yêu cầu kiểm',
    roles: ['CREW_LEADER'],
    channels: M,
    statuses: ['ACCEPTED'],
    command: 'INSPECTION_REQUEST_WITHDRAW',
    visibleIf: ['HAS_WAITING_BEFORE_REQUEST'],
  },
  {
    action: 'UPDATE_PROGRESS',
    label: 'Cập nhật tiến độ',
    roles: ['CREW_LEADER'],
    channels: M,
    statuses: ['IN_PROGRESS', 'REWORK_REQUIRED'],
    primary: true,
    command: 'PROGRESS_UPDATE',
    screen: 'MH-M05',
  },
  { action: 'REPORT_DONE', label: 'Báo Thi công xong', roles: ['CREW_LEADER'], channels: M, statuses: ['IN_PROGRESS'], command: 'TASK_REPORT_DONE' },
  {
    action: 'WITHDRAW_DONE',
    label: 'Rút lại',
    roles: ['CREW_LEADER'],
    channels: M,
    statuses: ['CONSTRUCTION_DONE'],
    command: 'TASK_WITHDRAW_DONE',
    visibleIf: ['WITHDRAW_DONE_ALLOWED'],
  },
  { action: 'REPORT_FIXED', label: 'Đã khắc phục', roles: ['CREW_LEADER'], channels: M, statuses: ['REWORK_REQUIRED'], command: 'TASK_REPORT_FIXED' },
  { action: 'VIEW_DEFECTS', label: 'Xem lỗi', roles: ['CREW_LEADER'], channels: M, statuses: ['REWORK_REQUIRED'], command: null, screen: 'MH-M07' },
  {
    action: 'SUBMIT_REPORT',
    label: 'Gửi báo cáo cấp tổ',
    roles: ['CREW_LEADER'],
    channels: M,
    statuses: ['PASSED'],
    primary: true,
    command: 'CREW_REPORT_SUBMIT',
    screen: 'MH-M08',
    visibleIf: ['CREW_STILL_PRESENT'],
  },
  {
    action: 'REVIEW_REQUEST',
    label: 'Yêu cầu xem xét',
    roles: ['CREW_LEADER'],
    channels: M,
    statuses: HELD_BY_CREW,
    command: 'REVIEW_REQUEST_CREATE',
    screen: 'MH-M09',
    visibleIf: ['NO_PENDING_REVIEW'],
  },
  {
    action: 'REVIEW_WITHDRAW',
    label: 'Rút yêu cầu xem xét',
    roles: ['CREW_LEADER'],
    channels: M,
    statuses: HELD_BY_CREW,
    command: 'REVIEW_REQUEST_WITHDRAW',
    visibleIf: ['HAS_PENDING_REVIEW'],
  },
  // ---- Tổ trưởng (Mobile), Điều phối viên (Mobile)
  {
    action: 'EXCEPTION_REQUEST',
    label: 'Xin ngoại lệ',
    roles: ['CREW_LEADER', 'COORDINATOR'],
    channels: M,
    statuses: ['AWAITING_ACCEPTANCE', 'ACCEPTED'],
    command: 'EXCEPTION_REQUEST',
    screen: 'MH-M04',
    visibleIf: ['NO_PENDING_EXCEPTION'],
  },
  {
    action: 'EXCEPTION_WITHDRAW',
    label: 'Rút yêu cầu',
    roles: ['CREW_LEADER'],
    channels: M,
    statuses: ['AWAITING_ACCEPTANCE', 'ACCEPTED'],
    command: 'EXCEPTION_WITHDRAW',
    screen: 'MH-M03',
    visibleIf: ['HAS_PENDING_EXCEPTION'],
  },
  // ---- QC (Mobile): ghi kết quả khi có yêu cầu đang chờ (trước, sau thi công, kiểm lại, kiểm bổ sung)
  {
    action: 'INSPECT',
    label: 'Ghi kết quả',
    roles: ['QC'],
    channels: M,
    statuses: ['ACCEPTED', 'CONSTRUCTION_DONE', 'PASSED', 'CREW_REPORTED'],
    command: 'INSPECTION_RECORD',
    screen: 'MH-M14',
    visibleIf: ['HAS_WAITING_REQUEST'],
    enabledIf: ['NOT_OWN_CREW'],
  },
  // ---- Mọi trạng thái trừ Hoàn tất, Đã hủy (4.1, quy ước)
  { action: 'WRITE_LOG', label: 'Ghi nhật ký', roles: ['CREW_LEADER'], channels: M, statuses: CREW_VISIBLE_OPEN, command: 'DAILY_LOG_CREATE', screen: 'MH-M06' },
  { action: 'WRITE_LOG', label: 'Ghi nhật ký', roles: ['COORDINATOR'], channels: WM, statuses: NOT_CLOSED, command: 'DAILY_LOG_CREATE', screen: 'MH-M06' },
  { action: 'CREATE_ISSUE', label: 'Ghi vướng mắc', roles: ['CREW_LEADER', 'QC'], channels: M, statuses: CREW_VISIBLE_OPEN, command: 'ISSUE_CREATE', screen: 'MH-M11' },
  { action: 'CREATE_ISSUE', label: 'Ghi vướng mắc', roles: ['COORDINATOR'], channels: WM, statuses: NOT_CLOSED, command: 'ISSUE_CREATE', screen: 'MH-M11' },
];

/** Thẻ Công việc của Tổ trưởng ghi chữ thay cho nút chính ở các trạng thái này (4.1) */
export const CREW_CARD_NOTE: Partial<Record<TaskStatus, string>> = {
  CONSTRUCTION_DONE: 'Chờ QC kiểm',
  CREW_REPORTED: 'Chờ xác nhận',
};
