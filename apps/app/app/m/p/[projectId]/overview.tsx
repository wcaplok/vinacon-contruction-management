// MH-M16 Tổng quan dự án trên Mobile
import { useEffect, useMemo, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { useNetInfo } from '@react-native-community/netinfo';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  ISSUE_CATEGORIES,
  ISSUE_CATEGORY_LABEL,
  PROGRESS_STEPS,
  PROGRESS_STEP_LABEL,
  SCREENS,
  TASK_STATUSES,
  TASK_STATUS_LABEL,
  WARNING_LABEL,
  type Role,
} from '@vinacon/shared';
import { z } from 'zod';
import { useQ } from '../../../../src/api/hooks';
import { fmtDate, fmtDateTime, fmtNumber, fmtQty } from '../../../../src/format';
import { overviewSchema } from '../../../../src/overview';
import { readOverviewCache, writeOverviewCache } from '../../../../src/offline/overview-cache';
import { useSession } from '../../../../src/session';
import { SelectField, type SelectOption } from '../../../../src/ui/SelectField';
import { color, font, touch } from '../../../../src/ui/theme';

export const SCREEN = SCREENS.find((screen) => screen.code === 'MH-M16')!;

const structureSchema = z.object({
  sections: z.array(z.object({
    id: z.number(),
    code: z.string(),
    name: z.string(),
    isActive: z.boolean(),
    areas: z.array(z.object({ id: z.number(), code: z.string(), name: z.string(), isActive: z.boolean() })),
  })),
});

const mobileOverviewSchema = overviewSchema.pick({
  generatedAt: true,
  tasksByStatus: true,
  overdueCount: true,
  overdueTaskIds: true,
  queueCount: true,
  longestWaitHours: true,
  queueRequestIds: true,
  queueTaskIds: true,
  strip: true,
  actions: true,
  behindTasks: true,
  readyForInspection: true,
  upcoming: true,
});

type MobileOverviewData = z.infer<typeof mobileOverviewSchema>;
type HealthTask = NonNullable<MobileOverviewData['behindTasks']>[number];
type OverviewAction = NonNullable<MobileOverviewData['actions']>[number];
type MetricCardProps = { label: string; value: number; note: string; tone?: 'warning' | 'danger'; onPress?: () => void };
type StaffRole = Extract<Role, 'PROJECT_MANAGER' | 'COORDINATOR' | 'QC'>;

const ROLE_LABEL: Record<StaffRole, string> = {
  PROJECT_MANAGER: 'Quản lý dự án',
  COORDINATOR: 'Điều phối viên',
  QC: 'QC',
};

const ACTION_LABEL: Record<string, string> = {
  EXCEPTION_PENDING: 'Ngoại lệ cần xử lý',
  PROJECT_ISSUE: 'Vướng mắc cần xử lý',
  ISSUE_TO_CONFIRM: 'Vướng mắc cần xác nhận',
  CONSECUTIVE_FAIL: 'Công việc kiểm Không đạt liên tiếp',
  TO_CONFIRM_COMPLETE: 'Xác nhận Hoàn tất',
  REVIEW_PENDING: 'Yêu cầu xem xét',
  COORD_ISSUE: 'Vướng mắc cần xử lý',
  ACCEPTANCE_OVERDUE: 'Tiếp nhận quá hạn',
  REPORT_ON_BEHALF: 'Báo cáo cấp Tổ cần xác nhận',
  UNKNOWN_REASON: 'Công việc chậm chưa rõ lý do',
  INSPECTION_PRE: 'Hàng chờ kiểm trước thi công',
  INSPECTION_POST: 'Hàng chờ kiểm sau thi công',
  INSPECTION_RECHECK: 'Hàng chờ kiểm lại',
};

const MISSING_LABEL: Record<string, string> = {
  NOT_ASSIGNED: 'Chưa giao cho Tổ',
  NOT_ACCEPTED: 'Chưa tiếp nhận',
  CHECKLIST_NOT_MET: 'Chưa đủ điều kiện bắt đầu',
  PRE_INSPECTION_PENDING: 'Chờ kiểm trước thi công',
  PREDECESSOR_NOT_DONE: 'Công việc tiền nhiệm chưa Hoàn tất',
};

export default function MobileProjectOverviewScreen() {
  const { projectId: rawProjectId } = useLocalSearchParams<{ projectId: string }>();
  const projectId = Number(rawProjectId);
  const validProjectId = Number.isSafeInteger(projectId) && projectId > 0;
  const { me } = useSession();
  const netInfo = useNetInfo();
  const connected = netInfo.isConnected !== false && netInfo.isInternetReachable !== false;
  const projectMember = me?.projects.find((item) => item.id === projectId);
  const roles = projectMember?.roles ?? [];
  const isManager = roles.includes('PROJECT_MANAGER');
  const isCoordinator = roles.includes('COORDINATOR');
  const isCoordinatorOnly = isCoordinator && !isManager;
  const isQcOnly = roles.includes('QC') && !isManager && !isCoordinator;
  const canView = Boolean(roles.some((role) => ['PROJECT_MANAGER', 'COORDINATOR', 'QC'].includes(role)))
    && me?.channel === 'MOBILE';
  const canOpenTaskList = isManager || isCoordinator;
  const allowedAreaIds = new Set(projectMember?.areaIds ?? []);
  const assignmentScope = isCoordinatorOnly ? [...allowedAreaIds].sort((left, right) => left - right).join(',') : 'project';
  const roleScope = [...roles].sort().join(',');
  const [selectedLocation, setSelectedLocation] = useState('');
  const [cachedData, setCachedData] = useState<{ scopeKey: string; overview: unknown; structure: unknown } | null>(null);
  const location = useMemo(() => {
    if (selectedLocation.startsWith('section:')) return { sectionId: Number(selectedLocation.slice('section:'.length)) };
    if (selectedLocation.startsWith('area:')) return { areaId: Number(selectedLocation.slice('area:'.length)) };
    return {};
  }, [selectedLocation]);
  const scopeKey = `${selectedLocation || 'all'}:${roleScope}:${assignmentScope}`;
  const accountId = me?.accountId;

  const overviewQuery = useQ('OVERVIEW', {
    projectId,
    ...location,
    ...(isCoordinatorOnly ? { myAreasOnly: true } : {}),
  }, { enabled: validProjectId && canView });
  const structureQuery = useQ('PROJECT_STRUCTURE', { projectId }, { enabled: validProjectId && canView });

  useEffect(() => {
    let active = true;
    setCachedData(null);
    if (!accountId || !validProjectId || !canView) return () => { active = false; };
    void readOverviewCache(accountId, projectId, scopeKey).then((entry) => {
      if (active && entry) setCachedData({ scopeKey, overview: entry.overview, structure: entry.structure });
    });
    return () => { active = false; };
  }, [accountId, canView, projectId, scopeKey, validProjectId]);

  const freshOverview = mobileOverviewSchema.safeParse(overviewQuery.data);
  const cachedOverview = mobileOverviewSchema.safeParse(cachedData?.scopeKey === scopeKey ? cachedData.overview : undefined);
  const data = freshOverview.success ? freshOverview.data : cachedOverview.success ? cachedOverview.data : null;
  const freshStructure = structureSchema.safeParse(structureQuery.data);
  const cachedStructure = structureSchema.safeParse(cachedData?.scopeKey === scopeKey ? cachedData.structure : undefined);
  const structure = freshStructure.success ? freshStructure.data : cachedStructure.success ? cachedStructure.data : null;

  useEffect(() => {
    if (!accountId || !validProjectId) return;
    const overview = mobileOverviewSchema.safeParse(overviewQuery.data);
    const projectStructure = structureSchema.safeParse(structureQuery.data);
    if (!overview.success || !projectStructure.success) return;
    void writeOverviewCache(accountId, projectId, scopeKey, {
      overview: overview.data,
      structure: projectStructure.data,
    });
  }, [accountId, overviewQuery.data, projectId, scopeKey, structureQuery.data, validProjectId]);

  const sections = structure?.sections.filter((section) => section.isActive) ?? [];
  const allAreas = sections.flatMap((section) => section.areas
    .filter((area) => area.isActive && (!isCoordinatorOnly || allowedAreaIds.has(area.id)))
    .map((area) => ({ ...area, sectionId: section.id, sectionCode: section.code, sectionName: section.name })));
  const visibleSections = isCoordinatorOnly
    ? sections.filter((section) => section.areas.some((area) => allowedAreaIds.has(area.id)))
    : sections;
  const locationOptions: SelectOption[] = [
    { value: '', label: 'Tất cả' },
    ...visibleSections.flatMap((section) => [
      { value: `section:${section.id}`, label: `${section.code} · ${section.name}` },
      ...allAreas.filter((area) => area.sectionId === section.id).map((area) => ({
        value: `area:${area.id}`,
        label: `${section.code} · ${area.code} ${area.name}`,
      })),
    ]),
  ];

  const strip = data?.strip ?? {
    inProgress: { count: 0, taskIds: [], filter: { projectId } },
    behind: { count: 0, lateStartCount: 0, taskIds: [], filter: { projectId } },
    overdue: { count: data?.overdueCount ?? 0, taskIds: data?.overdueTaskIds ?? [], filter: { projectId, warning: 'OVERDUE' } },
    blockingIssues: { count: 0, overdueIssues: 0, issueIds: [], taskIds: [], filter: { projectId } },
    inspectionQueue: { count: data?.queueCount ?? 0, longestWaitHours: data?.longestWaitHours ?? null, requestIds: data?.queueRequestIds ?? [], taskIds: data?.queueTaskIds ?? [], filter: { projectId } },
    suspended: { count: data?.tasksByStatus.SUSPENDED ?? 0, taskIds: [], filter: { projectId } },
  };
  const actions = (data?.actions ?? []).filter((action) => actionIsAvailableOnMobile(action.type, roles));
  const hasInspectionActions = actions.some((action) => action.type.startsWith('INSPECTION_'));
  const behindTasks = (data?.behindTasks ?? []).slice(0, 3);
  const qcReadyTasks = (data?.readyForInspection ?? []).slice(0, 3);
  const slowTasks = isQcOnly ? qcReadyTasks : behindTasks;
  const upcomingTasks = (data?.upcoming ?? []).slice(0, 3);
  const slowTitle = isQcOnly ? 'Sắp gọi kiểm' : isCoordinatorOnly ? 'Việc đang chạy trong khu' : 'Đang chậm';
  const isRefreshing = overviewQuery.isFetching || structureQuery.isFetching;
  const error = overviewQuery.error ?? structureQuery.error;

  function go(path: string, params: Record<string, string | number | undefined> = {}) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== '') query.set(key, String(value));
    }
    router.push(`${path}${query.size ? `?${query.toString()}` : ''}` as never);
  }

  function openTasks(params: Record<string, string | number | undefined> = {}) {
    if (!canOpenTaskList) return;
    go(`/m/p/${projectId}/tasks`, { ...location, ...params });
  }

  function openTask(taskId: number) {
    router.push(`/m/tasks/${taskId}` as never);
  }

  function openIssues(ids: number[] | string[]) {
    const idString = ids.join(',');
    if (!idString) return;
    go(`/m/p/${projectId}/issues`, { ids: idString });
  }

  function openQueue(requestIds: number[] | string[] = []) {
    go(`/m/p/${projectId}/inspection-queue`, requestIds.length > 0 ? { requestIds: requestIds.join(',') } : {});
  }

  function openAction(action: OverviewAction) {
    const ids = filterText(action.filter, 'ids');
    const requestIds = filterText(action.filter, 'requestIds');
    if (action.type === 'EXCEPTION_PENDING') {
      go(`/m/p/${projectId}/exceptions`, ids ? { ids } : {});
    } else if (action.type === 'REVIEW_PENDING') {
      go(`/m/p/${projectId}/review-requests`, ids ? { ids } : action.oldest ? { taskId: action.oldest.taskId } : {});
    } else if (action.type === 'PROJECT_ISSUE' || action.type === 'COORD_ISSUE' || action.type === 'ISSUE_TO_CONFIRM') {
      if (ids) go(`/m/p/${projectId}/issues`, { ids });
    } else if (action.type.startsWith('INSPECTION_')) {
      if (roles.includes('QC')) openQueue(requestIds ? requestIds.split(',') : []);
      else if (ids) openTasks({ ids });
    } else if (canOpenTaskList && ids) {
      openTasks({ ids });
    } else if (canOpenTaskList && action.oldest) {
      openTask(action.oldest.taskId);
    }
  }

  function refresh() {
    if (!connected) return;
    void Promise.all([overviewQuery.refetch(), structureQuery.refetch()]);
  }

  if (!validProjectId) return <Text style={styles.state}>Không tìm thấy dự án.</Text>;
  if (!canView) return <Text style={styles.state}>Bạn không có quyền xem tổng quan dự án trên Mobile.</Text>;

  const metricCards: MetricCardProps[] = [
    {
      label: 'Đang thực hiện', value: strip.inProgress.count,
      note: strip.inProgress.count === 0 ? 'Không có Công việc đang thực hiện' : 'Công việc đang thi công',
      onPress: canOpenTaskList && strip.inProgress.count > 0
        ? () => openTasks({ ids: strip.inProgress.taskIds.join(',') }) : undefined,
    },
    {
      label: 'Chậm', value: strip.behind.count,
      note: strip.behind.count === 0 ? 'Không có Công việc chậm' : `Gồm ${fmtNumber(strip.behind.lateStartCount)} bắt đầu trễ`,
      tone: strip.behind.count > 0 ? 'warning' : undefined,
      onPress: canOpenTaskList && strip.behind.count > 0
        ? () => openTasks({ ids: strip.behind.taskIds.join(',') }) : undefined,
    },
    {
      label: 'Quá hạn', value: strip.overdue.count,
      note: strip.overdue.count === 0 ? 'Không có Công việc quá hạn' : 'Theo hạn hiệu lực',
      tone: strip.overdue.count > 0 ? 'danger' : undefined,
      onPress: canOpenTaskList && strip.overdue.count > 0 ? () => openTasks({ ids: strip.overdue.taskIds.join(',') }) : undefined,
    },
    {
      label: 'Vướng mắc chặn', value: strip.blockingIssues.count,
      note: strip.blockingIssues.count === 0 ? 'Không có vướng mắc chặn' : `${fmtNumber(strip.blockingIssues.overdueIssues)} vướng mắc quá thời gian xử lý`,
      tone: strip.blockingIssues.count > 0 ? 'warning' : undefined,
      onPress: strip.blockingIssues.count > 0 ? () => openIssues(strip.blockingIssues.issueIds) : undefined,
    },
    {
      label: 'Chờ QC', value: strip.inspectionQueue.count,
      note: strip.inspectionQueue.count === 0 ? 'Hàng chờ trống' : `Chờ lâu nhất ${strip.inspectionQueue.longestWaitHours === null ? 'chưa có' : `${fmtNumber(strip.inspectionQueue.longestWaitHours)} giờ`}`,
      onPress: strip.inspectionQueue.count === 0 ? undefined : isQcOnly
        ? () => openQueue(strip.inspectionQueue.requestIds)
        : canOpenTaskList ? () => openTasks({ ids: strip.inspectionQueue.taskIds.join(',') }) : undefined,
    },
    {
      label: 'Tạm dừng', value: strip.suspended.count,
      note: strip.suspended.count === 0 ? 'Không có Công việc tạm dừng' : 'Công việc đang tạm dừng',
      onPress: canOpenTaskList && strip.suspended.count > 0 ? () => openTasks({ ids: strip.suspended.taskIds.join(',') }) : undefined,
    },
  ];

  const showQcQueueFallback = isQcOnly && !hasInspectionActions && strip.inspectionQueue.count > 0;
  const taskIds = (tasks: HealthTask[]) => tasks.map((task) => task.taskId).join(',');
  const offlineText = data
    ? `Số liệu lúc ${fmtDateTime(data.generatedAt)}${connected ? '' : ', đang mất kết nối'}`
    : connected ? 'Đang cập nhật số liệu…' : 'Đang mất kết nối. Chưa có số liệu đã tải trên thiết bị này.';

  return (
    <ScrollView
      contentContainerStyle={styles.page}
      refreshControl={(
        <RefreshControl
          refreshing={isRefreshing && connected}
          onRefresh={refresh}
          enabled={connected}
          colors={[color.primary]}
          tintColor={color.primary}
        />
      )}
    >
      <Text style={styles.title}>Tổng quan dự án</Text>
      <SelectField
        label="Hạng mục, khu vực"
        value={selectedLocation}
        options={locationOptions}
        placeholder="Tất cả"
        onChange={setSelectedLocation}
        style={styles.select}
      />
      <Text style={[styles.timestamp, !connected && styles.offlineTimestamp]}>{offlineText}</Text>
      {error && data ? <Text accessibilityRole="alert" style={styles.error}>Không thể làm mới số liệu. Đang hiển thị lần tải gần nhất.</Text> : null}
      {error && !data ? <Text accessibilityRole="alert" style={styles.error}>{error instanceof Error ? error.message : 'Không tải được tổng quan dự án.'}</Text> : null}
      {overviewQuery.isLoading && !data ? <View style={styles.loading}><ActivityIndicator color={color.primary} /><Text style={styles.muted}>Đang tính số liệu dự án…</Text></View> : null}

      {data ? <>
        <View style={styles.section}>
          <SectionHeading title="Dải tình hình" detail="Số liệu theo khu vực đang chọn" />
          <View style={styles.grid}>
            {metricCards.map((card) => <MetricCard key={card.label} {...card} />)}
          </View>
        </View>

        <View style={styles.panel}>
          <SectionHeading title={isQcOnly ? 'Hàng chờ kiểm' : 'Cần xử lý'} detail="Ưu tiên theo thời gian chờ và hạn xử lý" />
          {showQcQueueFallback ? <ActionRow
            title="Hàng chờ kiểm"
            detail={`${fmtNumber(strip.inspectionQueue.count)} mục${strip.inspectionQueue.longestWaitHours === null ? '' : ` · chờ lâu nhất ${fmtNumber(strip.inspectionQueue.longestWaitHours)} giờ`}`}
            role="QC"
            onPress={() => openQueue(strip.inspectionQueue.requestIds)}
          /> : null}
          {actions.length === 0 && !showQcQueueFallback
            ? <Text style={styles.emptyText}>{isQcOnly ? 'Hàng chờ trống' : 'Bạn không có việc nào đang chờ.'}</Text>
            : actions.map((action, index) => <ActionRow
              key={`${action.role ?? 'ROLE'}-${action.type}-${index}`}
              title={ACTION_LABEL[action.type] ?? 'Công việc cần xử lý'}
              detail={actionDetail(action)}
              role={action.role && action.role in ROLE_LABEL ? ROLE_LABEL[action.role as StaffRole] : 'Dự án'}
              overThreshold={action.overThreshold}
              onPress={() => openAction(action)}
            />)}
        </View>

        <View style={styles.panel}>
          <SectionHeading title={slowTitle} detail={isQcOnly ? 'Công việc đã sẵn sàng để gọi kiểm' : 'Tối đa 3 Công việc cần chú ý'} />
          {slowTasks.length === 0
            ? <Text style={styles.emptyText}>{isQcOnly ? 'Hàng chờ trống' : 'Mọi việc đang kịp kế hoạch.'}</Text>
            : slowTasks.map((task) => <OverviewTaskRow key={task.taskId} task={task} onPress={() => openTask(task.taskId)} />)}
          <Pressable
            accessibilityRole="link"
            accessibilityLabel="Xem tất cả Công việc cần chú ý"
            onPress={() => isQcOnly ? openQueue(strip.inspectionQueue.requestIds) : openTasks({ ids: strip.behind.taskIds.join(',') })}
            style={styles.seeAllButton}
          >
            <Text style={styles.linkText}>Xem tất cả ›</Text>
          </Pressable>
        </View>

        <View style={styles.panel}>
          <SectionHeading title={isQcOnly ? 'Mốc trước thi công sắp cần kiểm' : 'Sắp tới'} detail="Trong 3 ngày tới" />
          {upcomingTasks.length === 0
            ? <Text style={styles.emptyText}>{isQcOnly ? 'Chưa có mốc sắp cần kiểm.' : 'Chưa có Công việc sắp tới.'}</Text>
            : upcomingTasks.map((task) => <OverviewTaskRow key={task.taskId} task={task} missing={task.missing} onPress={() => openTask(task.taskId)} />)}
          <Pressable
            accessibilityRole="link"
            accessibilityLabel="Xem tất cả Công việc sắp tới"
            onPress={() => isQcOnly ? openQueue(strip.inspectionQueue.requestIds) : openTasks({ ids: taskIds(data.upcoming ?? []) })}
            style={styles.seeAllButton}
          >
            <Text style={styles.linkText}>Xem tất cả ›</Text>
          </Pressable>
        </View>

        <Text style={styles.webOnlyNote}>Bảng tiến độ theo khu vực, khối lượng và theo Tổ có đầy đủ trên Web.</Text>
      </> : null}
    </ScrollView>
  );
}

function actionIsAvailableOnMobile(type: string, roles: readonly Role[]): boolean {
  if (type === 'CATALOG_TO_ISSUE') return false;
  if (type.startsWith('INSPECTION_')) return roles.includes('QC');
  if (type === 'EXCEPTION_PENDING' || type === 'PROJECT_ISSUE') return roles.includes('PROJECT_MANAGER');
  if (type === 'REVIEW_PENDING' || type === 'COORD_ISSUE') return roles.includes('COORDINATOR');
  if (type === 'ISSUE_TO_CONFIRM') return roles.includes('PROJECT_MANAGER') || roles.includes('COORDINATOR') || roles.includes('QC');
  return ['CONSECUTIVE_FAIL', 'TO_CONFIRM_COMPLETE', 'ACCEPTANCE_OVERDUE', 'REPORT_ON_BEHALF', 'UNKNOWN_REASON']
    .includes(type) && (roles.includes('PROJECT_MANAGER') || roles.includes('COORDINATOR'));
}

function filterText(filter: Record<string, unknown>, key: string): string {
  const value = filter[key];
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  return Array.isArray(value) ? value.join(',') : '';
}

function actionDetail(action: OverviewAction): string {
  const oldest = action.oldest;
  return `${fmtNumber(action.count)} mục${oldest?.code ? ` · cũ nhất ${oldest.code}${oldest.name ? ` ${oldest.name}` : ''}` : ''}${oldest?.waitHours !== null && oldest?.waitHours !== undefined ? ` · chờ ${fmtNumber(oldest.waitHours)} giờ` : ''}${action.overThreshold ? ' · Quá hạn xử lý' : ''}`;
}

function SectionHeading({ title, detail }: { title: string; detail?: string }) {
  return <View style={styles.sectionHeading}>
    <Text style={styles.sectionTitle}>{title}</Text>
    {detail ? <Text style={styles.sectionDetail}>{detail}</Text> : null}
  </View>;
}

function MetricCard({ label, value, note, tone, onPress }: MetricCardProps) {
  return <Pressable
    accessibilityRole={onPress ? 'button' : undefined}
    accessibilityState={{ disabled: !onPress }}
    disabled={!onPress}
    onPress={onPress}
    style={[styles.metricCard, tone === 'warning' && styles.metricWarning, tone === 'danger' && styles.metricDanger]}
  >
    <Text style={styles.metricLabel}>{label}</Text>
    <Text style={[styles.metricValue, tone === 'warning' && styles.warningText, tone === 'danger' && styles.dangerText]}>{fmtNumber(value)}</Text>
    <Text style={styles.metricNote}>{note}</Text>
    {onPress ? <Text style={styles.metricLink}>Mở danh sách ›</Text> : null}
  </Pressable>;
}

function ActionRow({ title, detail, role, overThreshold = false, onPress }: {
  title: string;
  detail: string;
  role: string;
  overThreshold?: boolean;
  onPress: () => void;
}) {
  return <Pressable accessibilityRole="link" onPress={onPress} style={styles.actionRow}>
    <View style={styles.actionCopy}>
      <View style={styles.actionTitleRow}>
        <Text style={styles.actionTitle}>{title}</Text>
        <Text style={styles.roleBadge}>{role}</Text>
      </View>
      <Text style={styles.actionDetail}>{detail}</Text>
      {overThreshold ? <Text style={styles.overThreshold}>Quá hạn xử lý</Text> : null}
    </View>
    <Text style={styles.linkText}>Mở ›</Text>
  </Pressable>;
}

function OverviewTaskRow({ task, missing, onPress }: { task: HealthTask; missing?: string[]; onPress: () => void }) {
  const status = TASK_STATUSES.find((candidate) => candidate === task.status);
  const reworkStatus = TASK_STATUSES.find((candidate) => TASK_STATUS_LABEL[candidate] === 'Yêu cầu làm lại');
  const completeStep = PROGRESS_STEPS.find((step) => PROGRESS_STEP_LABEL[step] === 'Hoàn tất');
  const isRework = task.status === reworkStatus;
  const actualPercent = task.actualPercent === null ? null : Math.max(0, Math.min(100, task.actualPercent));
  const plannedPercent = task.plannedPercent === null ? null : Math.max(0, Math.min(100, task.plannedPercent));
  const progressText = isRework
    ? `Làm lại lần ${fmtNumber(task.reworkCount)}`
    : task.progressStep === completeStep
      ? 'Gần xong'
      : `${actualPercent === null ? 'Chưa cập nhật' : `${fmtNumber(actualPercent)}%`} · KH ${plannedPercent === null ? 'chưa có' : `${fmtNumber(plannedPercent)}%`}`;
  const reason = taskReason(task);
  const alerts = [
    ...(task.isOverdue ? [WARNING_LABEL.OVERDUE] : []),
    ...(!task.isOverdue && task.progressLabel === 'BEHIND' ? ['Chậm'] : []),
    ...(task.lateStart ? ['Bắt đầu trễ'] : []),
    ...(task.isDueSoon ? [WARNING_LABEL.DUE_SOON] : []),
  ];
  const statusLabel = status ? TASK_STATUS_LABEL[status] : task.status;

  return <Pressable accessibilityRole="link" onPress={onPress} style={styles.taskRow}>
    <View style={styles.taskTitleBlock}>
      <Text style={styles.taskTitle}>{task.code} · {task.name}</Text>
      <Text style={styles.taskMeta}>{task.areaCode} {task.areaName} · {task.crewName ?? 'Chưa có Tổ'} · hạn {fmtDate(task.effectiveDueDate)}</Text>
      {statusLabel ? <Text style={styles.taskStatus}>{statusLabel}</Text> : null}
    </View>
    {missing?.length ? <Text style={styles.missingText}>{missing.map((item) => MISSING_LABEL[item] ?? item).join(' · ')}</Text> : null}
    <View style={styles.progressLine}>
      <View style={styles.progressTrack}>
        {actualPercent !== null ? <View style={[styles.progressFill, { width: `${actualPercent}%` }]} /> : null}
      </View>
      <Text style={styles.progressText}>{progressText}</Text>
      {task.unit && task.plannedQuantity !== null
        ? <Text style={styles.progressText}>{fmtQty(task.cumulativeQuantity, task.plannedQuantity, task.unit)}</Text>
        : null}
    </View>
    {alerts.length > 0 || reason || task.isStale ? <View style={styles.warningLine}>
      {alerts.map((label) => <Text key={label} style={[styles.warningChip, label === WARNING_LABEL.OVERDUE && styles.dangerChip]}>{label}</Text>)}
      {reason ? <Text style={styles.reasonText}>{reason}</Text> : null}
      {task.otherReasons.length > 0 ? <Text style={styles.muted}>+{fmtNumber(task.otherReasons.length)} lý do khác</Text> : null}
      {task.isStale ? <Text style={styles.muted}>Lâu chưa cập nhật{task.lastProgressAt ? ` · ${fmtDateTime(task.lastProgressAt)}` : ''}</Text> : null}
    </View> : null}
  </Pressable>;
}

function taskReason(task: HealthTask): string | null {
  if (!task.reason || task.reason.type === 'UNKNOWN') {
    return task.needsAttention || task.progressLabel === 'BEHIND' || task.isOverdue ? 'Chậm chưa rõ lý do' : null;
  }
  const category = ISSUE_CATEGORIES.find((item) => item === task.reason?.category);
  const label = category ? ISSUE_CATEGORY_LABEL[category] : null;
  const text = [label, task.reason.content, task.reason.criterion].filter((item): item is string => Boolean(item)).join(': ');
  const detail = [
    text,
    task.reason.openDays === undefined ? null : `Mở ${fmtNumber(task.reason.openDays)} ngày`,
    task.reason.waitHours === undefined ? null : `Chờ ${fmtNumber(task.reason.waitHours)} giờ`,
    task.reason.handlerName ? `${task.reason.handlerName} đang xử lý` : null,
  ].filter((item): item is string => Boolean(item));
  return detail.length > 0 ? detail.join(' · ') : 'Chậm chưa rõ lý do';
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, gap: 12, padding: 16, paddingBottom: 24, backgroundColor: '#F8FAFC' },
  title: { color: '#172033', fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '700' },
  select: { minHeight: touch.minSize },
  timestamp: { color: '#64748B', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  offlineTimestamp: { color: '#92400E' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 },
  section: { gap: 10 },
  metricCard: { width: '48%', minHeight: 132, justifyContent: 'space-between', gap: 6, padding: 12, borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 12, backgroundColor: '#FFFFFF' },
  metricWarning: { borderColor: '#FDBA74', backgroundColor: '#FFF7ED' },
  metricDanger: { borderColor: '#FCA5A5', backgroundColor: '#FEF2F2' },
  metricLabel: { color: '#475569', fontFamily: font.family, fontSize: 16, lineHeight: 22, fontWeight: '600' },
  metricValue: { color: '#1D4ED8', fontFamily: font.family, fontSize: 26, lineHeight: 34, fontWeight: '700' },
  metricNote: { color: '#475569', fontFamily: font.family, fontSize: 16, lineHeight: 22 },
  metricLink: { color: '#1D4ED8', fontFamily: font.family, fontSize: 16, lineHeight: 22, fontWeight: '600' },
  panel: { gap: 8, padding: 12, borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 12, backgroundColor: '#FFFFFF' },
  sectionHeading: { gap: 2, paddingBottom: 4 },
  sectionTitle: { color: '#172033', fontFamily: font.family, fontSize: 18, lineHeight: 26, fontWeight: '700' },
  sectionDetail: { color: '#64748B', fontFamily: font.family, fontSize: 16, lineHeight: 22 },
  actionRow: { minHeight: touch.minSize, flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, borderTopWidth: 1, borderTopColor: '#F1F5F9' },
  actionCopy: { flex: 1, minWidth: 0, gap: 3 },
  actionTitleRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  actionTitle: { color: '#1E293B', fontFamily: font.family, fontSize: 16, lineHeight: 22, fontWeight: '600' },
  actionDetail: { color: '#64748B', fontFamily: font.family, fontSize: 16, lineHeight: 22 },
  roleBadge: { color: '#475569', fontFamily: font.family, fontSize: 16, lineHeight: 22, fontWeight: '600', backgroundColor: '#F1F5F9', borderRadius: 12, paddingHorizontal: 8, paddingVertical: 2 },
  overThreshold: { color: '#B91C1C', fontFamily: font.family, fontSize: 16, lineHeight: 22, fontWeight: '600' },
  taskRow: { gap: 7, paddingVertical: 10, borderTopWidth: 1, borderTopColor: '#F1F5F9' },
  taskTitleBlock: { gap: 2 },
  taskTitle: { color: '#1E293B', fontFamily: font.family, fontSize: 16, lineHeight: 23, fontWeight: '600' },
  taskMeta: { color: '#64748B', fontFamily: font.family, fontSize: 16, lineHeight: 22 },
  taskStatus: { alignSelf: 'flex-start', color: '#1E40AF', fontFamily: font.family, fontSize: 16, lineHeight: 22, fontWeight: '600', backgroundColor: '#DBEAFE', borderRadius: 12, paddingHorizontal: 9, paddingVertical: 3 },
  progressLine: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  progressTrack: { width: 120, height: 6, overflow: 'hidden', borderRadius: 4, backgroundColor: '#E2E8F0' },
  progressFill: { height: 6, borderRadius: 4, backgroundColor: '#2563EB' },
  progressText: { color: '#475569', fontFamily: font.family, fontSize: 16, lineHeight: 22 },
  warningLine: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  warningChip: { color: '#9A3412', fontFamily: font.family, fontSize: 16, lineHeight: 22, fontWeight: '600', backgroundColor: '#FFEDD5', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2 },
  dangerChip: { color: '#991B1B', backgroundColor: '#FEE2E2' },
  warningText: { color: '#C2410C' },
  dangerText: { color: '#B91C1C' },
  reasonText: { color: '#475569', fontFamily: font.family, fontSize: 16, lineHeight: 22 },
  missingText: { color: '#92400E', fontFamily: font.family, fontSize: 16, lineHeight: 22 },
  seeAllButton: { minHeight: touch.minSize, justifyContent: 'center', alignSelf: 'flex-start', paddingRight: 12 },
  linkText: { color: '#1D4ED8', fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  emptyText: { color: '#64748B', fontFamily: font.family, fontSize: 16, lineHeight: 24, paddingVertical: 6 },
  webOnlyNote: { color: '#64748B', fontFamily: font.family, fontSize: 16, lineHeight: 24, paddingHorizontal: 4, paddingBottom: 4 },
  loading: { minHeight: 160, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 },
  muted: { color: '#64748B', fontFamily: font.family, fontSize: 16, lineHeight: 22 },
  error: { color: '#991B1B', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  state: { padding: 16, color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
});
