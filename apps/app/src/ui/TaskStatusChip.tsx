import { TASK_STATUS_COLOR, TASK_STATUS_LABEL, type TaskStatus } from '@vinacon/shared';
import { StatusChip } from './StatusChip';

export function TaskStatusChip({ status, numberOfLines }: { status: TaskStatus; numberOfLines?: number }) {
  return <StatusChip label={TASK_STATUS_LABEL[status]} colorName={TASK_STATUS_COLOR[status]} numberOfLines={numberOfLines} />;
}
