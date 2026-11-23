import {
  CHECKLIST_GROUPS,
  CHECKLIST_RESULTS,
  TASK_STATUSES,
  TASK_STATUS_LABEL,
  type Blocker,
  type TaskDetailDto,
} from '@vinacon/shared';

const safetyGroup = CHECKLIST_GROUPS[CHECKLIST_GROUPS.length - 1];
const eligiblePredecessorStatuses = new Set<string>([TASK_STATUSES[4], TASK_STATUSES[6], TASK_STATUSES[7]]);

type ExceptionTask = Pick<TaskDetailDto, 'checklist' | 'predecessors'>;

export function hasRequestableExceptionItem(task: ExceptionTask, blockers: Blocker[]): boolean {
  const checklistBlockerIds = new Set(blockers.filter((blocker) => blocker.kind === 'CHECKLIST').map((blocker) => blocker.refId));
  const predecessorBlockerIds = new Set(blockers.filter((blocker) => blocker.kind === 'PREDECESSOR').map((blocker) => blocker.refId));
  return task.checklist.some((item) =>
    checklistBlockerIds.has(item.itemId)
      && item.isMandatory
      && !item.waived
      && item.group !== safetyGroup
      && item.result !== CHECKLIST_RESULTS[0],
  ) || task.predecessors.some((item) => predecessorBlockerIds.has(item.id) && eligiblePredecessorStatuses.has(item.status));
}

export function noEligibleExceptionMessage(task: ExceptionTask, blockers: Blocker[]): string {
  const checklistBlockerIds = new Set(blockers.filter((blocker) => blocker.kind === 'CHECKLIST').map((blocker) => blocker.refId));
  const predecessorBlockerIds = new Set(blockers.filter((blocker) => blocker.kind === 'PREDECESSOR').map((blocker) => blocker.refId));
  const reasons = [
    ...task.checklist
      .filter((item) => checklistBlockerIds.has(item.itemId) && item.isMandatory && !item.waived && item.group === safetyGroup)
      .map((item) => `${item.content} — Mục an toàn`),
    ...blockers
      .filter((blocker) => blocker.kind === 'BEFORE_POINT')
      .map((blocker) => `${blocker.description} — Điểm dừng, QC phải kiểm`),
    ...task.predecessors
      .filter((item) => predecessorBlockerIds.has(item.id) && !eligiblePredecessorStatuses.has(item.status))
      .map((item) => `${item.code} ${item.name} (${TASK_STATUS_LABEL[item.status]}) — Việc tiền nhiệm chưa Thi công xong`),
  ];

  return `Không có điều kiện nào được xin miễn. Các điều kiện còn thiếu: ${reasons.length > 0 ? reasons.join('; ') : 'Không còn điều kiện bắt đầu thiếu'}.`;
}
