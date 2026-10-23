/**
 * Bảng chuyển trạng thái Công việc – bản sao của task_transition_rule (SRS 3.6.1, 17 dòng).
 * CSDL mới là nơi chặn; bản sao này chỉ để giao diện và kiểm thử đối chiếu.
 * Kiểm thử `transitions.test.ts` của API so bản sao này với bảng trong CSDL; lệch là hỏng bản dựng.
 */
import type { IssueStatus, TaskStatus, TaskTransitionAction } from './enums';

export interface TaskTransition {
  ruleNo: number;
  from: TaskStatus | null;
  action: TaskTransitionAction;
  to: TaskStatus;
  /** Đích là "trạng thái ngay trước" (Rút lại, Tiếp tục) */
  toPrevious: boolean;
}

const t = (ruleNo: number, from: TaskStatus | null, action: TaskTransitionAction, to: TaskStatus, toPrevious = false): TaskTransition => ({
  ruleNo,
  from,
  action,
  to,
  toPrevious,
});

export const TASK_TRANSITIONS: readonly TaskTransition[] = [
  t(1, null, 'CREATE', 'UNASSIGNED'),
  t(2, 'UNASSIGNED', 'ASSIGN', 'AWAITING_ACCEPTANCE'),
  t(3, 'AWAITING_ACCEPTANCE', 'ACCEPT', 'ACCEPTED'),
  t(4, 'AWAITING_ACCEPTANCE', 'REVOKE', 'UNASSIGNED'),
  t(4, 'ACCEPTED', 'REVOKE', 'UNASSIGNED'),
  t(4, 'IN_PROGRESS', 'REVOKE', 'UNASSIGNED'),
  t(4, 'REWORK_REQUIRED', 'REVOKE', 'UNASSIGNED'),
  t(5, 'ACCEPTED', 'START', 'IN_PROGRESS'),
  t(6, 'IN_PROGRESS', 'REPORT_DONE', 'CONSTRUCTION_DONE'),
  t(7, 'CONSTRUCTION_DONE', 'WITHDRAW_DONE', 'IN_PROGRESS', true),
  t(7, 'CONSTRUCTION_DONE', 'WITHDRAW_DONE', 'REWORK_REQUIRED', true),
  t(8, 'CONSTRUCTION_DONE', 'INSPECT_PASS', 'PASSED'),
  t(9, 'CONSTRUCTION_DONE', 'INSPECT_FAIL', 'REWORK_REQUIRED'),
  t(9, 'PASSED', 'INSPECT_FAIL', 'REWORK_REQUIRED'),
  t(9, 'CREW_REPORTED', 'INSPECT_FAIL', 'REWORK_REQUIRED'),
  t(10, 'REWORK_REQUIRED', 'REPORT_FIXED', 'CONSTRUCTION_DONE'),
  t(11, 'PASSED', 'SUBMIT_REPORT', 'CREW_REPORTED'),
  t(12, 'CREW_REPORTED', 'REQUEST_REVISION', 'PASSED'),
  t(13, 'CREW_REPORTED', 'CONFIRM_COMPLETE', 'COMPLETED'),
  t(14, 'COMPLETED', 'REOPEN', 'CONSTRUCTION_DONE'),
  t(15, 'AWAITING_ACCEPTANCE', 'SUSPEND', 'SUSPENDED'),
  t(15, 'ACCEPTED', 'SUSPEND', 'SUSPENDED'),
  t(15, 'IN_PROGRESS', 'SUSPEND', 'SUSPENDED'),
  t(15, 'CONSTRUCTION_DONE', 'SUSPEND', 'SUSPENDED'),
  t(15, 'REWORK_REQUIRED', 'SUSPEND', 'SUSPENDED'),
  t(16, 'SUSPENDED', 'RESUME', 'AWAITING_ACCEPTANCE', true),
  t(16, 'SUSPENDED', 'RESUME', 'ACCEPTED', true),
  t(16, 'SUSPENDED', 'RESUME', 'IN_PROGRESS', true),
  t(16, 'SUSPENDED', 'RESUME', 'CONSTRUCTION_DONE', true),
  t(16, 'SUSPENDED', 'RESUME', 'REWORK_REQUIRED', true),
  t(17, 'UNASSIGNED', 'CANCEL', 'CANCELLED'),
  t(17, 'AWAITING_ACCEPTANCE', 'CANCEL', 'CANCELLED'),
  t(17, 'ACCEPTED', 'CANCEL', 'CANCELLED'),
  t(17, 'IN_PROGRESS', 'CANCEL', 'CANCELLED'),
  t(17, 'CONSTRUCTION_DONE', 'CANCEL', 'CANCELLED'),
  t(17, 'REWORK_REQUIRED', 'CANCEL', 'CANCELLED'),
  t(17, 'PASSED', 'CANCEL', 'CANCELLED'),
  t(17, 'CREW_REPORTED', 'CANCEL', 'CANCELLED'),
  t(17, 'SUSPENDED', 'CANCEL', 'CANCELLED'),
];

/** Thao tác bắt buộc lý do ở CSDL (fn_task_status_before, RL-14) */
export const TRANSITIONS_REQUIRING_REASON: readonly TaskTransitionAction[] = [
  'REVOKE',
  'REOPEN',
  'SUSPEND',
  'CANCEL',
  'REQUEST_REVISION',
];

/** Vướng mắc: 4 trạng thái, 5 chuyển đổi (SRS 3.6.2) */
export const ISSUE_TRANSITIONS: readonly { no: number; from: IssueStatus; to: IssueStatus; reasonRequired: boolean }[] = [
  { no: 2, from: 'NEW', to: 'IN_PROGRESS', reasonRequired: false },
  { no: 3, from: 'NEW', to: 'RESOLVED', reasonRequired: false },
  { no: 3, from: 'IN_PROGRESS', to: 'RESOLVED', reasonRequired: false },
  { no: 4, from: 'RESOLVED', to: 'CLOSED', reasonRequired: false },
  { no: 5, from: 'RESOLVED', to: 'IN_PROGRESS', reasonRequired: true },
];

/** Trạng thái còn "mở" (chưa Hoàn tất, chưa Đã hủy) */
export const OPEN_TASK_STATUSES: readonly TaskStatus[] = [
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

/** Trạng thái tính sắp đến hạn, quá hạn (v_task_tracking; FR-33 (2)) */
export const DUE_TRACKED_STATUSES: readonly TaskStatus[] = ['UNASSIGNED', 'AWAITING_ACCEPTANCE', 'ACCEPTED', 'IN_PROGRESS'];

export function findTransition(from: TaskStatus, action: TaskTransitionAction, to: TaskStatus): TaskTransition | undefined {
  return TASK_TRANSITIONS.find((x) => x.from === from && x.action === action && x.to === to);
}
