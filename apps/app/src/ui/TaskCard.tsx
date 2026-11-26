import { Pressable, StyleSheet, Text, View } from 'react-native';
import { EXCEPTION_CARD_STATUS_LABEL, EXCEPTION_STATUSES, PROGRESS_STEP_LABEL, TASK_PLAN_LABEL_SHORT, type TaskCardDto } from '@vinacon/shared';
import { fmtDue, fmtQty, fmtNumber } from '../format';
import { formatTaskHealthReason } from '../task-health';
import { Button } from './Button';
import { TaskStatusChip } from './TaskStatusChip';
import { StatusChip } from './StatusChip';
import { WarningChips } from './WarningChips';
import { TaskProgress } from './TaskProgress';
import { color, font } from './theme';

export function TaskCard({ task, onAction, onActionMenu, onPress, startRequiresConnection = false, showCrew = false, showProgress = false, trackingLayout = false }: {
  task: TaskCardDto;
  onAction(action: string): void;
  onActionMenu?(): void;
  onPress?(): void;
  startRequiresConnection?: boolean;
  showCrew?: boolean;
  showProgress?: boolean;
  trackingLayout?: boolean;
}) {
  const primary = task.actions?.find((action) => action.primary
    && (action.enabled || (action.action === 'START' && action.blockers.length > 0)));
  const viewDefectsAction = task.actions?.find((action) => action.action === 'VIEW_DEFECTS');
  const hasMenuActions = Boolean(onActionMenu && task.actions?.some((action) => !action.primary));
  const startOffline = primary?.action === 'START' && startRequiresConnection;
    const locationSummary = [
      `${task.areaCode} · ${task.areaName}`,
      ...(showCrew ? [task.crewName ?? 'Chưa phân Tổ'] : []),
      fmtDue(task),
    ].join(' · ');
      const trackingLocationSummary = [
        task.areaName,
        ...(showCrew ? [task.crewName ?? 'Chưa phân Tổ'] : []),
        fmtDue(task),
      ].join(' · ');
    const quantitySummary = task.plannedQuantity !== null && task.unit ? fmtQty(task.cumulativeQuantity, task.plannedQuantity, task.unit) : null;
  const exceptionBadgeLabel = task.exceptionStatus ? EXCEPTION_CARD_STATUS_LABEL[task.exceptionStatus] : undefined;
  const showExceptionBadge = Boolean(exceptionBadgeLabel)
    && (task.exceptionStatus !== EXCEPTION_STATUSES[1] || task.status === 'AWAITING_ACCEPTANCE' || task.status === 'ACCEPTED');
  const exceptionBadgeColor = task.exceptionStatus === EXCEPTION_STATUSES[0] ? 'orange' : task.exceptionStatus === EXCEPTION_STATUSES[1] ? 'green' : 'red';
      const healthReason = formatTaskHealthReason({
        actualPercent: task.actualPercent ?? task.health?.actualPercent ?? null,
        plannedPercent: task.plannedPercent ?? task.health?.plannedPercent ?? null,
        progressLabel: task.progressLabel ?? task.health?.progressLabel ?? 'ON_TRACK',
        reason: task.reason,
        otherReasons: task.otherReasons,
      });
    return (
      <View style={[styles.card, trackingLayout && styles.trackingCard]}>
      <Pressable
        accessibilityRole={onPress ? 'button' : undefined}
        accessibilityLabel={onPress ? `Mở chi tiết Công việc ${task.code}` : undefined}
        disabled={!onPress}
        onPress={onPress}
        style={styles.details}
      >
          {trackingLayout ? <>
            <Text style={styles.trackingTitle}><Text style={styles.trackingCode}>{task.code}</Text> {task.name}</Text>
              <View style={styles.trackingChips}><TaskStatusChip status={task.status} numberOfLines={1} /><WarningChips warnings={task.warnings} progressLabel={task.progressLabel ?? task.health?.progressLabel} lateStart={task.lateStart ?? task.health?.lateStart} trackingLayout /></View>
              <Text style={styles.trackingMeta}>{trackingLocationSummary}</Text>
            {showProgress ? <TaskProgress
              actualPercent={task.actualPercent ?? task.health?.actualPercent ?? null}
              plannedPercent={task.plannedPercent ?? task.health?.plannedPercent ?? null}
              progressLabel={task.progressLabel ?? task.health?.progressLabel}
              cumulativeQuantity={task.cumulativeQuantity}
              plannedQuantity={task.plannedQuantity}
              unit={task.unit}
              planLabel={TASK_PLAN_LABEL_SHORT}
              compact
            /> : null}
            {healthReason ? <Text style={styles.trackingMeta}>{healthReason}</Text> : null}
            {task.otherReasons && task.otherReasons.length > 0 ? <Text style={styles.trackingMeta}>+{fmtNumber(task.otherReasons.length)} lý do khác</Text> : null}
          </> : <>
            <View style={styles.head}><Text style={styles.code}>{task.code}</Text><TaskStatusChip status={task.status} numberOfLines={1} /></View>
            <Text style={styles.title}>{task.name}</Text>
            {showExceptionBadge && exceptionBadgeLabel ? <StatusChip label={exceptionBadgeLabel} colorName={exceptionBadgeColor} /> : null}
            <Text style={styles.meta}>{task.areaCode} · {task.areaName}</Text>
            {showCrew ? <Text style={styles.meta}>{`Tổ: ${task.crewName ?? 'Chưa phân tổ'}`}</Text> : null}
            <Text style={styles.meta}>{fmtDue(task)}</Text>
          </>}
          {task.status === 'SUSPENDED' && task.suspendReason ? <Text style={styles.meta}>Lý do tạm dừng: {task.suspendReason}</Text> : null}
            {!trackingLayout && showProgress ? <Text style={styles.meta}>{task.progressStep ? PROGRESS_STEP_LABEL[task.progressStep] : 'Chưa cập nhật tiến độ'}</Text> : null}
          {!trackingLayout && task.plannedQuantity !== null && task.unit ? <Text style={styles.meta}>{fmtQty(task.cumulativeQuantity, task.plannedQuantity, task.unit)}</Text> : null}
          {!trackingLayout ? <WarningChips warnings={task.warnings} /> : null}
      </Pressable>
          {task.firstDefect && viewDefectsAction ? (
            <Pressable
              accessibilityRole="link"
              accessibilityState={{ disabled: !viewDefectsAction.enabled }}
              disabled={!viewDefectsAction.enabled}
              onPress={() => onAction('VIEW_DEFECTS')}
              style={[styles.defectCallout, !viewDefectsAction.enabled && styles.defectCalloutDisabled]}
            >
              <Text style={styles.defect}>Lỗi: {task.firstDefect.criterion} – {task.firstDefect.description} ›</Text>
          </Pressable>
        ) : null}
      {primary || hasMenuActions ? <View style={styles.actions}>
          {primary ? <Button
            label={startOffline ? `${primary.label} · Cần kết nối` : primary.label}
            kind={startOffline ? 'disabled' : 'primary'}
            disabled={startOffline}
            style={styles.primaryButton}
            onPress={() => onAction(primary.action)}
          /> : null}
          {hasMenuActions ? <Button label="Thao tác" kind="secondary" style={styles.menuButton} onPress={onActionMenu} /> : null}
      </View> : null}
      {task.cardNote ? <Text style={styles.meta}>{task.cardNote}</Text> : null}
    </View>
  );
}

  const styles = StyleSheet.create({
    card: { gap: 10, padding: 16, borderWidth: 1, borderColor: color.border, borderRadius: 10, backgroundColor: color.bg },
    details: { gap: 8 },
    head: { flexDirection: 'row', gap: 8, justifyContent: 'space-between', alignItems: 'center' },
    actions: { flexDirection: 'row', gap: 8 },
    primaryButton: { flex: 1 },
    menuButton: { minWidth: 104 },
    code: { flexShrink: 0, color: color.textMuted, fontWeight: '600' },
    title: { color: color.text, fontSize: 16, fontWeight: '700' },
    meta: { color: color.textMuted },
    trackingCard: { gap: 12, padding: 16, borderRadius: 12 },
    trackingTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  trackingCode: { color: color.text, fontWeight: '700' },
  trackingChips: { gap: 6, alignItems: 'flex-start' },
    trackingMeta: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
      defectCallout: { padding: 10, borderWidth: 1, borderColor: '#FECACA', borderRadius: 8, backgroundColor: '#FEF2F2' },
      defectCalloutDisabled: { opacity: 0.55 },
      defect: { color: '#991B1B', fontWeight: '600' },
  });
