import {
  ISSUE_CATEGORIES,
  ISSUE_CATEGORY_LABEL,
  TASK_HEALTH_REASON_LABEL,
  TASK_LATE_START_LABEL,
  TASK_PLAN_LABEL,
  TASK_PLAN_LABEL_SHORT,
  TASK_PLAN_NOT_SET_LABEL,
  TASK_PROGRESS_LABEL,
  TASK_PROGRESS_NOT_REPORTED_LABEL,
  TASK_UNKNOWN_REASON_LINE_LABEL,
  WARNING_LABEL,
  type TaskHealthReasonType,
} from '@vinacon/shared';
import { fmtNumber } from './format';

export type TaskHealthReasonLike = {
  type: string;
  category?: string;
  content?: string;
  criterion?: string | null;
  openDays?: number;
  waitHours?: number;
  handlerName?: string | null;
  checklistGroups?: string[];
  reworkCount?: number;
};

export type TaskHealthLike = {
  actualPercent: number | null;
  plannedPercent: number | null;
  progressLabel: string;
  isOverdue?: boolean;
  needsAttention?: boolean;
  reason?: TaskHealthReasonLike | null;
  otherReasons?: TaskHealthReasonLike[];
};

export function overviewProgressBadge(task: {
  progressLabel: 'OVERDUE' | 'BEHIND' | 'DUE_SOON' | 'ON_TRACK';
  lateStart?: boolean;
}): { label: string; colorName: 'red' | 'orange' | 'green' } | null {
  if (task.progressLabel === 'ON_TRACK') return null;
  if (task.progressLabel === 'BEHIND' && task.lateStart) {
    return { label: TASK_LATE_START_LABEL, colorName: 'orange' };
  }
  return {
    label: TASK_PROGRESS_LABEL[task.progressLabel],
    colorName: task.progressLabel === 'OVERDUE' ? 'red' : 'orange',
  };
}

export function taskHealthWarningLabels(task: {
  progressLabel?: 'OVERDUE' | 'BEHIND' | 'DUE_SOON' | 'ON_TRACK';
  lateStart?: boolean;
  warnings?: {
    overdue?: boolean;
    dueSoon?: boolean;
    blockingIssue?: boolean;
    attention?: readonly string[];
  };
}): Array<{ label: string; colorName: 'red' | 'orange' | 'green' }> {
  const progressLabel = task.progressLabel;
  if (progressLabel !== undefined) {
    const badge = overviewProgressBadge({ progressLabel, lateStart: task.lateStart });
    return badge ? [badge] : [];
  }

  const labels: Array<{ label: string; colorName: 'red' | 'orange' | 'green' }> = [];
  if (task.warnings?.overdue) labels.push({ label: WARNING_LABEL.OVERDUE, colorName: 'red' });
  else if (task.warnings?.dueSoon) labels.push({ label: WARNING_LABEL.DUE_SOON, colorName: 'orange' });
  if (task.lateStart) labels.push({ label: TASK_LATE_START_LABEL, colorName: 'orange' });
  if (task.warnings?.blockingIssue) labels.push({ label: WARNING_LABEL.BLOCKING_ISSUE, colorName: 'orange' });
  for (const warning of task.warnings?.attention ?? []) {
    if (warning in WARNING_LABEL) labels.push({ label: WARNING_LABEL[warning as keyof typeof WARNING_LABEL], colorName: 'orange' });
  }
  return labels;
}

export function taskPercentages(
  task: Pick<TaskHealthLike, 'actualPercent' | 'plannedPercent'>,
  planLabel: typeof TASK_PLAN_LABEL | typeof TASK_PLAN_LABEL_SHORT = TASK_PLAN_LABEL,
): string {
  const actual = task.actualPercent === null ? TASK_PROGRESS_NOT_REPORTED_LABEL : `${fmtNumber(clampPercent(task.actualPercent))}%`;
  const planned = task.plannedPercent === null ? TASK_PLAN_NOT_SET_LABEL : `${fmtNumber(clampPercent(task.plannedPercent))}%`;
  return `${actual} · ${planLabel} ${planned}`;
}

export function formatTaskHealthReason(task: TaskHealthLike): string | null {
  const reason = task.reason;
  if (!reason || reason.type === 'UNKNOWN') {
    return task.needsAttention || (task.progressLabel !== undefined && task.progressLabel !== 'ON_TRACK') || task.isOverdue
      ? TASK_UNKNOWN_REASON_LINE_LABEL
      : null;
  }

  const reasonType = reason.type as TaskHealthReasonType;
  const category = ISSUE_CATEGORIES.find((item) => item === reason.category);
  const categoryLabel = category ? ISSUE_CATEGORY_LABEL[category] : null;
  const detail = [categoryLabel, reason.content, reason.criterion].filter((item): item is string => Boolean(item)).join(': ');
  const label = detail || TASK_HEALTH_REASON_LABEL[reasonType] || TASK_UNKNOWN_REASON_LINE_LABEL;
  const checklist = reason.checklistGroups?.length ? `: ${reason.checklistGroups.join(', ')}` : '';
  const rework = reason.reworkCount === undefined ? '' : ` lần ${fmtNumber(reason.reworkCount)}`;
  const suffix = [
    reason.openDays === undefined ? null : `Mở ${fmtNumber(reason.openDays)} ngày`,
    reason.waitHours === undefined ? null : `Chờ ${fmtNumber(reason.waitHours)} giờ`,
    reason.handlerName ? `${reason.handlerName} đang xử lý` : null,
  ].filter((item): item is string => Boolean(item));
  const labeledDetail = `${label}${checklist}${reason.type === 'REWORK' ? rework : ''}`;
  return suffix.length > 0 ? `${labeledDetail} · ${suffix.join(' · ')}` : labeledDetail;
}

export function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value));
}
