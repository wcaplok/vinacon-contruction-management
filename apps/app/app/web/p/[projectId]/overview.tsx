// MH-W21 Bảng tổng quan dự án (Web)
import { useMemo, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import {
  INSPECTION_REQUEST_STATUS_LABEL,
  INSPECTION_REQUEST_TYPES,
  INSPECTION_REQUEST_TYPE_LABEL,
  CONCLUSION_LABEL,
  SCREENS,
  TASK_PLAN_LABEL,
  TASK_STATUSES,
  TASK_STATUS_LABEL,
  WARNING_LABEL,
  inspectionQueueRowSchema,
  type TaskStatus,
} from '@vinacon/shared';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';
import { z } from 'zod';
import { downloadExcelExport } from '../../../../src/api/client';
import { useQ } from '../../../../src/api/hooks';
import { fmtDate, fmtDateTime, fmtNumber, fmtQty } from '../../../../src/format';
import { overviewSchema, type OverviewData } from '../../../../src/overview';
import { formatTaskHealthReason, overviewProgressBadge } from '../../../../src/task-health';
import { useSession } from '../../../../src/session';
import { ExcelExportDialog } from '../../../../src/ui/ExcelExportDialog';
import { SelectField, type SelectOption } from '../../../../src/ui/SelectField';
import { TaskStatusChip } from '../../../../src/ui/TaskStatusChip';
import { TaskProgress } from '../../../../src/ui/TaskProgress';
import { color, font } from '../../../../src/ui/theme';

export const SCREEN = SCREENS.find((screen) => screen.code === 'MH-W21')!;

const inspectionQueueSchema = z.array(inspectionQueueRowSchema);

const structureSchema = z.object({
  sections: z.array(z.object({
    id: z.number(),
    code: z.string(),
    name: z.string(),
    isActive: z.boolean(),
    areas: z.array(z.object({ id: z.number(), code: z.string(), name: z.string(), isActive: z.boolean() })),
  })),
});

type HealthTask = NonNullable<OverviewData['behindTasks']>[number];
type UpcomingTask = NonNullable<OverviewData['upcoming']>[number];
type OverviewAction = NonNullable<OverviewData['actions']>[number];
type AreaGrid = NonNullable<OverviewData['areaGrid']>;
type AreaGridRow = AreaGrid['rows'][number];
type AreaGridCell = AreaGridRow['cells'][number];
type GridTask = AreaGridCell['tasks'][number];
const warningFilters = ['DUE_SOON', 'OVERDUE', 'BEHIND', 'BLOCKING_ISSUE', 'ATTENTION'] as const;
type OverviewWarningFilter = (typeof warningFilters)[number];

const COMPLETED_TASK_STATUS = TASK_STATUSES.find((status) => TASK_STATUS_LABEL[status] === TASK_STATUS_LABEL.COMPLETED);

const ACTION_LABEL: Record<string, string> = {
  EXCEPTION_PENDING: 'Ngoại lệ cần xử lý',
  PROJECT_ISSUE: 'Vướng mắc cấp Dự án',
  ISSUE_TO_CONFIRM: 'Vướng mắc chờ xác nhận đóng',
  CONSECUTIVE_FAIL: 'Công việc Không đạt liên tiếp',
  CATALOG_TO_ISSUE: 'Danh mục chờ ban hành',
  TO_CONFIRM_COMPLETE: 'Xác nhận Hoàn tất',
  REVIEW_PENDING: 'Yêu cầu xem xét',
  COORD_ISSUE: 'Vướng mắc đang giữ',
  ACCEPTANCE_OVERDUE: 'Chờ Tổ trưởng tiếp nhận quá ngưỡng',
  REPORT_ON_BEHALF: 'Gửi báo cáo cấp Tổ thay',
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

export default function WebProjectOverviewScreen() {
  const { projectId: rawProjectId } = useLocalSearchParams<{ projectId: string }>();
  const projectId = Number(rawProjectId);
  const validProjectId = Number.isSafeInteger(projectId) && projectId > 0;
  const { width } = useWindowDimensions();
  const compact = width < 1120;
  const { me } = useSession();
  const projectMember = me?.projects.find((item) => item.id === projectId);
  const roles = projectMember?.roles ?? [];
  const isManager = roles.includes('PROJECT_MANAGER');
  const isCoordinator = roles.includes('COORDINATOR');
  const isQcOnly = roles.includes('QC') && !isManager && !isCoordinator;
  const isCoordinatorOnly = isCoordinator && !isManager;
  const canView = Boolean(roles.some((role) => ['PROJECT_MANAGER', 'COORDINATOR', 'QC'].includes(role)))
    && me?.channel === 'WEB';
  const canOpenTaskList = isManager || isCoordinator;
  const assignedAreaIds = new Set(projectMember?.areaIds ?? []);
  const [sectionId, setSectionId] = useState('');
  const [areaId, setAreaId] = useState('');
  const [warning, setWarning] = useState<OverviewWarningFilter | ''>('');
  const [exportOpen, setExportOpen] = useState(false);
  const [sectionCollapseOverrides, setSectionCollapseOverrides] = useState<Map<number, boolean>>(() => new Map());

  const overviewParams = useMemo(() => ({
    projectId,
    ...(sectionId ? { sectionId: Number(sectionId) } : {}),
    ...(areaId ? { areaId: Number(areaId) } : {}),
    ...(warning ? { warning } : {}),
    ...(isCoordinatorOnly ? { myAreasOnly: true } : {}),
  }), [projectId, sectionId, areaId, warning, isCoordinatorOnly]);
  const overviewQuery = useQ('OVERVIEW', overviewParams, { enabled: validProjectId && canView });
  const structureQuery = useQ('PROJECT_STRUCTURE', { projectId }, { enabled: validProjectId && canView });
  const queueQuery = useQ('INSPECTION_QUEUE', { projectId, view: 'OPEN', ...(areaId ? { areaId: Number(areaId) } : {}) }, { enabled: validProjectId && canView && isQcOnly });
  const overview = overviewSchema.safeParse(overviewQuery.data);
  const data = overview.success ? overview.data : null;
  const structure = structureSchema.safeParse(structureQuery.data);
  const queue = inspectionQueueSchema.safeParse(queueQuery.data);
  const allSections = structure.success ? structure.data.sections.filter((section) => section.isActive) : [];
  const sections = isCoordinatorOnly
    ? allSections.filter((section) => section.areas.some((area) => area.isActive && assignedAreaIds.has(area.id)))
    : allSections;
  const selectedSection = sections.find((section) => String(section.id) === sectionId);
  const areas = (selectedSection?.areas ?? sections.flatMap((section) => section.areas))
    .filter((area) => area.isActive && (!isCoordinatorOnly || assignedAreaIds.has(area.id)));
  const areaOptions: SelectOption[] = [
    { value: '', label: 'Tất cả khu vực' },
    ...areas.map((area) => ({ value: String(area.id), label: `${area.code} · ${area.name}` })),
  ];
  const sectionOptions: SelectOption[] = [
    { value: '', label: 'Tất cả hạng mục' },
    ...sections.map((section) => ({ value: String(section.id), label: `${section.code} · ${section.name}` })),
  ];
  const warningOptions: SelectOption[] = [
    { value: '', label: 'Tất cả cảnh báo' },
    ...warningFilters.map((value) => ({ value, label: WARNING_LABEL[value] })),
  ];
  const queueAreaKeys = new Set(areas.map((area) => `${area.code}::${area.name}`));
  const overviewQueueTaskIds = data?.strip?.inspectionQueue.taskIds;
  const queueRows = queue.success
    ? queue.data.filter((row) => (overviewQueueTaskIds === undefined || overviewQueueTaskIds.includes(row.taskId))
      && (!sectionId || queueAreaKeys.has(`${row.areaCode}::${row.areaName}`)))
    : [];
  const queueGroups = INSPECTION_REQUEST_TYPES
    .map((requestType) => ({
      requestType,
      count: queueRows.filter((row) => row.requestType === requestType).length,
      rows: queueRows
        .filter((row) => row.requestType === requestType)
        .sort((left, right) => Number(right.overdue) - Number(left.overdue) || right.waitingHours - left.waitingHours)
        .slice(0, 5),
    }))
    .filter((group) => group.rows.length > 0);
  queueGroups.sort((left, right) => {
    const overdueDifference = Number(right.rows.some((row) => row.overdue)) - Number(left.rows.some((row) => row.overdue));
    const leftLongestWait = left.rows[0]?.waitingHours ?? 0;
    const rightLongestWait = right.rows[0]?.waitingHours ?? 0;
    return overdueDifference || rightLongestWait - leftLongestWait;
  });
  const error = overviewQuery.error ?? structureQuery.error ?? (isQcOnly ? queueQuery.error : null);
  const parseError = overviewQuery.data !== undefined && !overview.success;
  const assignedAreaNames = sections.flatMap((section) => section.areas)
    .filter((area) => area.isActive && assignedAreaIds.has(area.id))
    .map((area) => area.name).join(', ') || 'Chưa có khu vực được phân công';
  const queueParseError = isQcOnly && queueQuery.data !== undefined && !queue.success;
  const isRefreshing = overviewQuery.isFetching || structureQuery.isFetching || (isQcOnly && queueQuery.isFetching);
  const sectionsInGrid = useMemo(() => {
    const rows = data?.areaGrid?.rows ?? [];
    return sections
      .filter((section) => !sectionId || String(section.id) === sectionId)
      .filter((section) => !areaId || section.areas.some((area) => String(area.id) === areaId))
      .map((section) => {
        const activeAreaIds = new Set(section.areas.filter((area) => area.isActive).map((area) => area.id));
        return {
          sectionId: section.id,
          sectionCode: section.code,
          sectionName: section.name,
          rows: rows.filter((row) => row.sectionId === section.id && activeAreaIds.has(row.areaId) && row.done.total > 0)
            .sort((left, right) => left.areaCode.localeCompare(right.areaCode, 'vi', { numeric: true })),
        };
      })
      .filter((section) => section.rows.length > 0)
      .sort((left, right) => left.sectionCode.localeCompare(right.sectionCode, 'vi', { numeric: true }));
  }, [areaId, data?.areaGrid?.rows, sectionId, sections]);
  const collapsedSections = useMemo(() => new Set(sectionsInGrid
    .filter((section, index) => sectionCollapseOverrides.get(section.sectionId) ?? index > 0)
    .map((section) => section.sectionId)), [sectionCollapseOverrides, sectionsInGrid]);

  function go(path: string, params: Record<string, unknown>) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined || value === null || value === '') continue;
      if (Array.isArray(value)) query.set(key, value.join(','));
      else if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') query.set(key, String(value));
    }
    router.push(`${path}${query.size ? `?${query.toString()}` : ''}` as never);
  }

  function taskListPath() {
    return `/web/p/${projectId}/${isQcOnly ? 'trace' : 'tasks'}`;
  }

  function openTasks(params: Record<string, unknown> = {}, metric = 'Tổng quan dự án') {
    if (!canOpenTaskList && !isQcOnly) return;
    const scope = {
      ...(sectionId ? { sectionId: Number(sectionId) } : {}),
      ...(areaId ? { areaId: Number(areaId) } : {}),
      ...(warning ? { warning } : {}),
      ...(isCoordinator ? { myAreasOnly: isCoordinatorOnly } : {}),
    };
    if (isQcOnly) {
      go(taskListPath(), {
        ...scope,
        ...params,
        traceFromScreen: 'MH-W21',
        traceTitle: 'Danh sách Công việc',
        traceMetric: metric,
        traceFilters: areaId ? areaOptions.find((option) => option.value === areaId)?.label ?? 'Khu vực đã chọn'
          : sectionId ? sectionOptions.find((option) => option.value === sectionId)?.label ?? 'Hạng mục đã chọn'
            : 'Tất cả khu vực',
      });
      return;
    }
    go(taskListPath(), { ...scope, ...params });
  }

  function openAllProjectTasks() {
    go(`/web/p/${projectId}/tasks`, { myAreasOnly: false });
  }

  function openTask(taskId: number) {
    router.push(`/web/p/${projectId}/tasks/${taskId}` as never);
  }

  function openIssues(ids: number[] | string[]) {
    const idString = ids.join(',');
    if (!idString) return;
    router.push(`/web/p/${projectId}/issues?ids=${encodeURIComponent(idString)}` as never);
  }

  function openQueue(requestIds: number[] | string[]) {
    const requestIdString = requestIds.join(',');
    go(`/web/p/${projectId}/inspection-queue`, {
      ...(areaId ? { areaId: Number(areaId) } : {}),
      ...(requestIdString ? { requestIds: requestIdString } : {}),
    });
  }

  function openAction(action: OverviewAction) {
    const filter = action.filter;
    const ids = typeof filter.ids === 'string' ? filter.ids : '';
    const reason = typeof filter.reason === 'string' ? filter.reason : action.type === 'UNKNOWN_REASON' ? 'UNKNOWN' : undefined;
    const requestIds = typeof filter.requestIds === 'string' ? filter.requestIds : '';
    if (action.type === 'EXCEPTION_PENDING') {
      go(`/web/p/${projectId}/exceptions`, ids ? { ids } : {});
    } else if (action.type === 'REVIEW_PENDING') {
      go(`/web/p/${projectId}/review-requests`, ids ? { ids } : action.oldest ? { taskId: action.oldest.taskId } : {});
    } else if (action.type === 'PROJECT_ISSUE' || action.type === 'COORD_ISSUE' || action.type === 'ISSUE_TO_CONFIRM') {
      if (ids) router.push(`/web/p/${projectId}/issues?ids=${encodeURIComponent(ids)}` as never);
    } else if (action.type.startsWith('INSPECTION_')) {
      openQueue(requestIds ? requestIds.split(',') : []);
    } else if (action.type === 'CATALOG_TO_ISSUE') {
      router.push(`/web/p/${projectId}/work-types` as never);
    } else if (action.type === 'CONSECUTIVE_FAIL') {
      router.push(`/web/p/${projectId}/reports/quality` as never);
    } else if (ids) {
      openTasks({ ids, reason }, ACTION_LABEL[action.type] ?? 'Công việc cần xử lý');
    } else if (action.oldest) {
      openTask(action.oldest.taskId);
    }
  }

  if (!validProjectId) return <Text style={styles.state}>Không tìm thấy dự án.</Text>;
  if (!canView) return <Text style={styles.state}>Bạn không có quyền xem tổng quan dự án trên Web.</Text>;

  const strip = data?.strip ?? {
    inProgress: { count: 0, taskIds: [], filter: { projectId } },
    behind: { count: 0, lateStartCount: 0, taskIds: [], filter: { projectId } },
    overdue: { count: data?.overdueCount ?? 0, taskIds: data?.overdueTaskIds ?? [], filter: { projectId, warning: 'OVERDUE' } },
    blockingIssues: { count: 0, overdueIssues: 0, issueIds: [], taskIds: [], filter: { projectId } },
    inspectionQueue: { count: data?.queueCount ?? 0, longestWaitHours: data?.longestWaitHours ?? null, requestIds: data?.queueRequestIds ?? [], taskIds: data?.queueTaskIds ?? [], filter: { projectId } },
    suspended: { count: data?.tasksByStatus.SUSPENDED ?? 0, taskIds: [], filter: { projectId } },
  };
  const actions = data?.actions ?? [];
  const behindTasks = (data?.behindTasks ?? []).slice(0, 5);
  const readyTasks = (data?.readyForInspection ?? []).slice(0, 5);
  const slowPanelTasks = isQcOnly ? readyTasks : behindTasks;
  const slowTitle = isQcOnly ? 'Sắp gọi kiểm' : isCoordinatorOnly ? 'Việc đang chạy trong khu' : 'Đang chậm';
  const upcomingTasks = (data?.upcoming ?? []).slice(0, 5);
  const quality = data?.quality;
  function refresh() {
    void Promise.all([
      overviewQuery.refetch(),
      structureQuery.refetch(),
      ...(isQcOnly ? [queueQuery.refetch()] : []),
    ]);
  }

  function toggleSection(section: number) {
    const sectionIndex = sectionsInGrid.findIndex((group) => group.sectionId === section);
    const isCollapsed = sectionCollapseOverrides.get(section) ?? sectionIndex > 0;
    setSectionCollapseOverrides((current) => new Map(current).set(section, !isCollapsed));
  }

  const matrixAreaNames = sections.flatMap((section) => section.areas)
    .filter((area) => area.isActive && (!isCoordinatorOnly || assignedAreaIds.has(area.id))
      && (!sectionId || selectedSection?.areas.some((candidate) => candidate.id === area.id))
      && (!areaId || area.id === Number(areaId)))
    .map((area) => area.name);
  const matrixScopeDetail = isCoordinatorOnly
    ? `${matrixAreaNames.join(', ') || 'Chưa có khu vực được phân công'} · cột theo trình tự thi công`
    : `${areaId ? matrixAreaNames[0] ?? 'Khu vực đã chọn' : sectionId ? selectedSection?.name ?? 'Hạng mục đã chọn' : 'toàn dự án'} · cột theo trình tự thi công`;

  const projectMetricCards = data ? [
    {
      key: 'inProgress', label: TASK_STATUS_LABEL.IN_PROGRESS, value: strip.inProgress.count,
      note: (data.tasksByStatus.REWORK_REQUIRED ?? 0) > 0 ? `gồm ${fmtNumber(data.tasksByStatus.REWORK_REQUIRED)} ${TASK_STATUS_LABEL.REWORK_REQUIRED}` : undefined,
      onPress: strip.inProgress.count > 0 ? () => openTasks({ ids: strip.inProgress.taskIds.join(',') }, 'Đang thực hiện') : undefined,
    },
    {
      key: 'behind', label: 'Chậm', value: strip.behind.count,
      note: strip.behind.count === 0 ? 'Không có việc chậm' : strip.behind.lateStartCount > 0 ? `gồm ${fmtNumber(strip.behind.lateStartCount)} Bắt đầu trễ` : undefined,
      tone: strip.behind.count > 0 ? 'warning' as const : undefined,
      onPress: strip.behind.count > 0 ? () => openTasks({ ids: strip.behind.taskIds.join(',') }, 'Công việc chậm') : undefined,
    },
    {
      key: 'overdue', label: 'Quá hạn', value: strip.overdue.count,
      note: strip.overdue.count === 0 ? 'Không có việc quá hạn' : 'Theo hạn hiệu lực',
      tone: strip.overdue.count > 0 ? 'danger' as const : undefined,
      onPress: strip.overdue.count > 0 ? () => openTasks({ ...strip.overdue.filter }, 'Công việc quá hạn') : undefined,
    },
    {
      key: 'blockingIssues', label: 'Vướng mắc chặn', value: strip.blockingIssues.count,
      note: strip.blockingIssues.count === 0 ? 'Không có vướng mắc chặn' : `${fmtNumber(strip.blockingIssues.overdueIssues)} vướng mắc quá thời gian xử lý`,
      onPress: strip.blockingIssues.count > 0 ? () => isQcOnly
        ? openTasks({ ids: strip.blockingIssues.taskIds.join(',') }, 'Vướng mắc chặn')
        : openIssues(strip.blockingIssues.issueIds) : undefined,
    },
    {
      key: 'inspectionQueue', label: 'Chờ QC', value: strip.inspectionQueue.count,
      note: strip.inspectionQueue.count === 0 ? 'Hàng chờ trống' : `lâu nhất ${strip.inspectionQueue.longestWaitHours === null ? 'chưa có' : `${fmtNumber(strip.inspectionQueue.longestWaitHours)} giờ`}`,
      onPress: strip.inspectionQueue.count > 0 ? () => isQcOnly
        ? openQueue(strip.inspectionQueue.requestIds)
        : openTasks({ ids: strip.inspectionQueue.taskIds.join(',') }, 'Hàng chờ QC') : undefined,
    },
    {
      key: 'suspended', label: TASK_STATUS_LABEL.SUSPENDED, value: strip.suspended.count,
      note: strip.suspended.count === 0 ? `Không có Công việc ${TASK_STATUS_LABEL.SUSPENDED.toLowerCase()}` : undefined,
      onPress: strip.suspended.count > 0 ? () => openTasks({ ...strip.suspended.filter }, 'Công việc tạm dừng') : undefined,
    },
  ] : [];

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={[styles.heading, compact && styles.headingCompact]}>
        <View style={styles.headingCopy}>
          <Text style={styles.title}>Tổng quan dự án</Text>
        </View>
        <View style={styles.headingActions}>
          <Text style={styles.updatedAt}>{data ? `Số liệu lúc ${fmtDateTime(data.generatedAt)}` : 'Đang cập nhật số liệu…'}</Text>
          <Pressable accessibilityRole="button" disabled={isRefreshing} onPress={refresh} style={styles.secondaryButton}>
            {isRefreshing ? <ActivityIndicator size="small" color={color.primary} /> : null}
            <Text style={styles.buttonText}>{isRefreshing ? 'Đang làm mới…' : 'Làm mới'}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => setExportOpen(true)} style={styles.secondaryButton}>
            <Text style={styles.buttonText}>Xuất Excel</Text>
          </Pressable>
        </View>
      </View>

      {isCoordinatorOnly ? <View style={styles.coordinatorScope}>
        <Text style={styles.scopeText} numberOfLines={2}>Khu phụ trách: {assignedAreaNames}</Text>
        <Pressable accessibilityRole="link" onPress={openAllProjectTasks}>
          <Text style={styles.linkText}>Xem Công việc toàn dự án ›</Text>
        </Pressable>
      </View> : null}

      <View style={[styles.filterRow, compact && styles.filterRowCompact]}>
        <SelectField label="Hạng mục" value={sectionId} options={sectionOptions} allOptionValue="" onChange={(value) => { setSectionId(value); setAreaId(''); }} style={styles.filter} />
        <SelectField label="Khu vực" value={areaId} options={areaOptions} allOptionValue="" onChange={setAreaId} style={styles.filter} />
        <SelectField label="Cảnh báo" value={warning} options={warningOptions} allOptionValue="" onChange={(value) => setWarning(value as OverviewWarningFilter | '')} style={styles.filter} />
      </View>

      {error ? <Text accessibilityRole="alert" style={styles.error}>{error instanceof Error ? error.message : 'Không tải được tổng quan dự án.'}</Text> : null}
      {parseError ? <Text accessibilityRole="alert" style={styles.error}>Dữ liệu tổng quan chưa đúng định dạng. Hãy làm mới lại trang.</Text> : null}
      {queueParseError ? <Text accessibilityRole="alert" style={styles.error}>Dữ liệu hàng chờ kiểm chưa đúng định dạng. Hãy làm mới lại trang.</Text> : null}
      {overviewQuery.isLoading && !data ? <View style={styles.loading}><ActivityIndicator color={color.primary} /><Text style={styles.tableText}>Đang tính số liệu dự án…</Text></View> : null}

      {data ? <>
        <View style={styles.metricGrid}>
          {projectMetricCards.map((metric) => <MetricCard
            key={metric.key}
            label={metric.label}
            value={fmtNumber(metric.value)}
            note={metric.note}
            tone={metric.tone}
            onPress={metric.onPress}
          />)}
        </View>

        <View style={styles.panel}>
          <SectionHeading
            title={isQcOnly ? 'Hàng chờ kiểm' : isCoordinatorOnly ? 'Cần xử lý' : 'Cần anh xử lý'}
            detail={isQcOnly ? `${fmtNumber(strip.inspectionQueue.count)} mục · chờ lâu xử lý trước` : `${fmtNumber(actions.length)} nhóm · quá hạn xử lý lên đầu`}
          />
          <ScrollView style={styles.actionList} nestedScrollEnabled>
            {isQcOnly
              ? queueQuery.isLoading
                ? <Text style={styles.emptyText}>Đang tải hàng chờ kiểm…</Text>
                : queueRows.length === 0
                  ? <Text style={styles.emptyText}>Hàng chờ kiểm trống.</Text>
                  : queueGroups.map((group) => <View key={group.requestType} style={styles.queueGroup}>
                    <Text style={styles.queueGroupTitle}>{INSPECTION_REQUEST_TYPE_LABEL[group.requestType]} · {fmtNumber(group.count)} mục</Text>
                    {group.rows.map((row) => <InspectionQueueItem key={row.requestId} row={row} onPress={() => openQueue([row.requestId])} />)}
                  </View>)
              : actions.length === 0
                ? <Text style={styles.emptyText}>Bạn không có việc nào đang chờ.</Text>
                : actions.map((action, index) => <ActionRow key={`${action.role ?? 'ROLE'}-${action.type}-${index}`} action={action} onPress={() => openAction(action)} />)}
          </ScrollView>
          {isQcOnly ? <Pressable accessibilityRole="link" onPress={() => openQueue(strip.inspectionQueue.requestIds)}>
            <Text style={styles.linkText}>Mở Hàng chờ kiểm ›</Text>
          </Pressable> : null}
        </View>

        <View style={[styles.dualPanelRow, compact && styles.dualPanelRowCompact, slowPanelTasks.length > 0 && upcomingTasks.length > 0 && styles.dualPanelRowStretch]}>
          <View style={[styles.panel, styles.flexPanel]}>
            <SectionHeading title={slowTitle} detail={isQcOnly ? 'bước 75% hoặc Gần xong' : isCoordinatorOnly ? 'có vấn đề lên đầu' : 'quá hạn trước, lệch nhiều lên đầu'} />
            <ScrollView style={styles.taskListScroll} nestedScrollEnabled>
              {slowPanelTasks.length === 0
                ? <Text style={styles.emptyText}>{isQcOnly ? 'Chưa có Công việc sẵn sàng để gọi kiểm.' : 'Mọi việc đang kịp kế hoạch.'}</Text>
                : slowPanelTasks.map((task) => <HealthTaskRow key={task.taskId} task={task} onPress={() => openTask(task.taskId)} />)}
            </ScrollView>
            <Pressable accessibilityRole="link" onPress={() => isQcOnly
              ? openQueue(strip.inspectionQueue.requestIds)
              : openTasks({ ids: (data.behindTasks ?? []).map((task) => task.taskId).join(',') }, 'Công việc cần theo dõi')}>
              <Text style={styles.linkText}>{isQcOnly ? 'Xem tất cả trong Hàng chờ kiểm ›' : 'Xem tất cả trong Theo dõi Công việc ›'}</Text>
            </Pressable>
          </View>
          <View style={[styles.panel, styles.flexPanel]}>
            <SectionHeading title={isQcOnly ? 'Mốc trước thi công sắp cần kiểm' : 'Sắp tới'} detail={isQcOnly ? 'bắt đầu trong 3 ngày' : 'bắt đầu trong 3 ngày, chưa sẵn sàng'} />
            <ScrollView style={styles.taskListScroll} nestedScrollEnabled>
              {upcomingTasks.length === 0
                ? <Text style={styles.emptyText}>{isQcOnly ? 'Các mốc trước thi công đã sẵn sàng.' : 'Các việc 3 ngày tới đã sẵn sàng.'}</Text>
                : upcomingTasks.map((task) => <UpcomingTaskRow key={task.taskId} task={task} onPress={() => openTask(task.taskId)} />)}
            </ScrollView>
            <Pressable accessibilityRole="link" onPress={() => isQcOnly
              ? openQueue(strip.inspectionQueue.requestIds)
              : openTasks({ ids: (data.upcoming ?? []).map((task) => task.taskId).join(',') }, 'Công việc sắp tới')}>
              <Text style={styles.linkText}>{isQcOnly ? 'Xem tất cả trong Hàng chờ kiểm ›' : 'Xem tất cả Công việc sắp tới ›'}</Text>
            </Pressable>
          </View>
        </View>

        {!isQcOnly && data.areaGrid ? <View style={styles.panel}>
          <SectionHeading title="Tiến độ theo khu vực" detail={matrixScopeDetail} />
          {sectionsInGrid.length === 0
            ? <Text style={styles.emptyText}>Chưa có Hạng mục trong phạm vi lọc.</Text>
            : <View style={styles.matrixViewport}>
              <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={styles.matrixScroll}>
                <View style={{ minWidth: 220 + data.areaGrid.columns.length * 220 + 280, width: '100%' }}>
                  <ScrollView style={styles.matrixVerticalScroll} nestedScrollEnabled>
                    <View style={[styles.matrixRow, styles.matrixStickyHeader]}>
                      <View style={[styles.matrixHeaderCell, styles.areaColumn, styles.stickyAreaColumn, styles.stickyHeaderArea]}><Text style={styles.matrixHeaderText}>Khu vực</Text></View>
                      {data.areaGrid.columns.map((column) => <View key={column.workTypeId} style={styles.matrixHeaderCell}>
                        <Text style={styles.matrixHeaderText}>{column.code} · {column.name}</Text>
                      </View>)}
                      <View style={[styles.matrixHeaderCell, styles.doneColumn]}><Text style={styles.matrixHeaderText}>Đã xong</Text></View>
                    </View>
                    {sectionsInGrid.map((group) => {
                      const isCollapsed = collapsedSections.has(group.sectionId);
                      return <View key={group.sectionId}>
                        <Pressable accessibilityRole="button" onPress={() => toggleSection(group.sectionId)} style={styles.groupSummary}>
                          <Text style={[styles.groupSummaryText, styles.stickyGroupLabel]}>{group.sectionName}</Text>
                          <Text style={styles.groupToggleText}>{isCollapsed
                            ? `⌄ Mở · ${fmtNumber(group.rows.reduce((sum, row) => sum + row.done.total, 0))} Công việc · bấm để mở`
                            : '⌃ Thu gọn'}</Text>
                        </Pressable>
                        {!isCollapsed && group.rows.length === 0
                          ? <Text style={styles.emptyText}>Chưa có khu vực đang hoạt động trong Hạng mục này.</Text>
                          : null}
                        {!isCollapsed ? group.rows.map((row) => <View key={row.areaId} style={styles.matrixRow}>
                          <View style={[styles.matrixCell, styles.areaColumn, styles.stickyAreaColumn, styles.stickyAreaCell]}>
                            <Text style={styles.areaName}>{row.areaName}</Text>
                          </View>
                          {data.areaGrid!.columns.map((column) => {
                            const cell = row.cells.find((candidate) => candidate.workTypeId === column.workTypeId);
                            return <MatrixCell key={`${row.areaId}-${column.workTypeId}`} cell={cell} onTask={openTask} onList={(ids) => openTasks({ sectionId: row.sectionId, areaId: row.areaId, workTypeId: column.workTypeId, ids: ids.join(',') }, 'Công việc theo khu vực')} />;
                          })}
                          <View style={[styles.matrixCell, styles.doneColumn]}>
                            <Text style={styles.tableText}>
                              Thi công {fmtNumber(row.done.constructed)}/{fmtNumber(row.done.total)} · Đạt {fmtNumber(row.done.passed)}/{fmtNumber(row.done.total)} · {COMPLETED_TASK_STATUS ? TASK_STATUS_LABEL[COMPLETED_TASK_STATUS] : ''} {fmtNumber(row.done.completed)}/{fmtNumber(row.done.total)}
                            </Text>
                          </View>
                        </View>) : null}
                      </View>;
                    })}
                  </ScrollView>
                </View>
              </ScrollView>
            </View>}
        </View> : null}

        {isQcOnly ? <View style={styles.panel}>
          <SectionHeading title="Chất lượng gần đây" detail="7 ngày qua" />
          <Text style={styles.qualityRecentSummary}>
            Đạt ngay lần kiểm đầu tuần này: {quality?.firstPassRateThisWeek.rate === null || quality?.firstPassRateThisWeek.rate === undefined ? 'Chưa có' : `${fmtNumber(quality.firstPassRateThisWeek.rate)}%`} ({fmtNumber(quality?.firstPassRateThisWeek.passedCount ?? 0)}/{fmtNumber(quality?.firstPassRateThisWeek.totalCount ?? 0)} mốc)
            {quality?.crewWithMostFails ? ` · Tổ không đạt nhiều nhất: ${quality.crewWithMostFails.crewName} (${fmtNumber(quality.crewWithMostFails.count)} lần)` : ''}
          </Text>
          {(quality?.recentFails ?? []).length === 0
            ? <Text style={styles.emptyText}>Chưa có lần kiểm Không đạt gần đây.</Text>
            : quality?.recentFails?.map((item) => <Pressable key={item.inspectionId} accessibilityRole="link" onPress={() => go(`/web/p/${projectId}/trace`, {
              taskId: item.taskId,
              inspectionId: item.inspectionId,
              traceFromScreen: 'MH-W21',
              traceTitle: 'Chất lượng gần đây',
              traceMetric: item.code,
            })} style={styles.qualityRow}>
              <View style={styles.grow}>
                <Text style={styles.qualityTitle}>{item.code} {item.name}</Text>
                <Text style={styles.mutedText}>{item.crewName ?? 'Chưa có Tổ'} · {item.criterion ?? 'Chưa có tiêu chí'} · {fmtDate(item.recordedAt)}</Text>
              </View>
              <View style={styles.qualityActions}>
                <Text style={styles.failChip}>{CONCLUSION_LABEL.FAIL}</Text>
                <Text style={styles.openButtonText}>Mở ›</Text>
              </View>
            </Pressable>)}
        </View> : <>
          <View style={[styles.tierSixRow, compact && styles.tierSixRowCompact]}>
          <View style={[styles.panel, styles.flexPanel]}>
            <SectionHeading title="Khối lượng theo công tác" detail="đã báo / dự kiến" />
            <ScrollView style={styles.summaryScroll} nestedScrollEnabled>
            {(data.quantities ?? []).length === 0
              ? <Text style={styles.emptyText}>Chưa có Công việc khai báo khối lượng.</Text>
              : data.quantities?.map((item) => <Pressable key={`${item.workTypeId}-${item.unit ?? ''}`} accessibilityRole="link" onPress={() => openTasks({ ...item.filter }, 'Khối lượng theo công tác')} style={styles.simpleRow}>
                <Text style={styles.tableText}>
                  <Text style={styles.simpleRowTitle}>{item.workTypeName}</Text> · {fmtQty(item.cumulativeQuantity, item.plannedQuantity, item.unit ?? 'đơn vị')} · {fmtNumber(item.reportedTasks)}/{fmtNumber(item.plannedTasks)} việc có báo khối lượng
                </Text>
              </Pressable>)}
            </ScrollView>
          </View>
          <View style={[styles.panel, styles.flexPanel]}>
            <SectionHeading title="Chất lượng tuần này" detail={`Tuần lịch ${fmtDate(quality?.firstPassRateThisWeek.weekStart ?? data.firstPassRateThisWeek.weekStart)} – ${fmtDate(quality?.firstPassRateThisWeek.weekEnd ?? data.firstPassRateThisWeek.weekEnd)}`} />
            <ScrollView style={styles.summaryScroll} nestedScrollEnabled>
            <Pressable accessibilityRole="link" disabled={data.firstPassRateThisWeek.taskIds.length === 0} onPress={() => openTasks({ ids: data.firstPassRateThisWeek.taskIds.join(',') }, 'Đạt ở lần kiểm đầu')} style={styles.qualitySummary}>
              <Text style={styles.qualityRate}>{quality?.firstPassRateThisWeek.rate === null || quality?.firstPassRateThisWeek.rate === undefined ? 'Chưa có' : `${fmtNumber(quality.firstPassRateThisWeek.rate)}%`}</Text>
              <Text style={styles.tableText}>Đạt ở lần kiểm đầu</Text>
              <Text style={styles.metricDetail}>{fmtNumber(quality?.firstPassRateThisWeek.passedCount ?? data.firstPassRateThisWeek.passedCount)}/{fmtNumber(quality?.firstPassRateThisWeek.totalCount ?? data.firstPassRateThisWeek.totalCount)} mốc</Text>
            </Pressable>
            <View style={styles.qualitySummaryDetails}>
              <Text style={styles.tableText}>Không đạt trong tuần lịch: {fmtNumber(quality?.failsThisWeek ?? 0)}</Text>
              <Text style={styles.tableText}>Công việc không đạt liên tiếp: {fmtNumber(quality?.consecutiveFailTasks.length ?? 0)}</Text>
            </View>
            <Pressable accessibilityRole="link" onPress={() => router.push(`/web/p/${projectId}/reports/quality` as never)}>
              <Text style={styles.linkText}>Mở Báo cáo chất lượng ›</Text>
            </Pressable>
            </ScrollView>
          </View>
          </View>
          <View style={styles.panel}>
            <SectionHeading title="Theo Tổ" detail={isCoordinatorOnly ? 'Tổ có Công việc trong khu' : 'mọi Tổ trong dự án'} />
            <ScrollView horizontal showsHorizontalScrollIndicator style={styles.crewViewport} contentContainerStyle={styles.crewHorizontalContent}>
              <ScrollView style={styles.crewVerticalScroll} stickyHeaderIndices={[0]} nestedScrollEnabled>
                <View style={[styles.crewRow, styles.crewHeader]}>
                  <CrewCell style={styles.crewNameCell} label="Tổ" header />
                  <CrewCell label="Đang giữ" header />
                  <CrewCell label="Đang làm" header />
                  <CrewCell label="Chậm, quá hạn" header />
                  <CrewCell label="Vướng mắc mở" header />
                  <CrewCell label="Không đạt 7 ngày" header />
                  <CrewCell style={styles.crewLastProgressCell} label="Báo tiến độ lần cuối" header />
                </View>
                {(data.crews ?? []).length === 0
                  ? <Text style={styles.emptyText}>Chưa có số liệu theo Tổ.</Text>
                  : data.crews?.map((crew) => <Pressable key={crew.crewId} accessibilityRole="link" onPress={() => openTasks({ ...crew.filter }, 'Công việc theo Tổ')} style={styles.crewRow}>
                    <CrewCell style={styles.crewNameCell} value={crew.crewName} />
                    <CrewCell value={fmtNumber(crew.holding)} />
                    <CrewCell value={fmtNumber(crew.inProgress)} />
                    <CrewCell value={fmtNumber(crew.behindOrOverdue)} />
                    <CrewCell value={fmtNumber(crew.openIssues)} />
                    <CrewCell value={fmtNumber(crew.failsLast7Days)} />
                    <CrewCell style={styles.crewLastProgressCell} value={crew.lastProgressAt ? fmtDateTime(crew.lastProgressAt) : 'Chưa báo tiến độ'} />
                  </Pressable>)}
              </ScrollView>
            </ScrollView>
            <Text style={styles.crewFootnote}>Không đạt tính trong 7 ngày gần nhất; đã trừ lần kiểm liên quan vướng mắc đã đóng do nguyên nhân ngoài Tổ.</Text>
          </View>
        </>}
      </> : null}

      <ExcelExportDialog
        visible={exportOpen}
        reportTitle="Bảng tổng quan"
        filterSummary={`Hạng mục: ${sectionOptions.find((option) => option.value === sectionId)?.label ?? 'Tất cả'}; Khu vực: ${areaOptions.find((option) => option.value === areaId)?.label ?? 'Tất cả'}; Cảnh báo: ${warningOptions.find((option) => option.value === warning)?.label ?? 'Tất cả cảnh báo'}${isCoordinatorOnly ? '; Phạm vi khu vực phụ trách' : ''}`}
        onCancel={() => setExportOpen(false)}
        onExport={() => downloadExcelExport({
          projectId,
          report: 'overview',
          ...(sectionId ? { sectionId: Number(sectionId) } : {}),
          ...(areaId ? { areaId: Number(areaId) } : {}),
          ...(warning ? { warning } : {}),
          ...(isCoordinatorOnly ? { myAreasOnly: true } : {}),
        })}
      />
    </ScrollView>
  );
}

function MetricCard({ label, value, note, tone, onPress }: { label: string; value: string; note?: string; tone?: 'warning' | 'danger'; onPress?: () => void }) {
  return <Pressable accessibilityRole={onPress ? 'button' : undefined} disabled={!onPress} onPress={onPress} style={[styles.metricCard, tone === 'warning' && styles.metricWarning, tone === 'danger' && styles.metricDanger]}>
    <Text style={[styles.metricValue, tone === 'warning' && styles.warningText, tone === 'danger' && styles.dangerText]}>{value}</Text>
    <Text style={styles.metricLabel}>{label}</Text>
    <View style={styles.metricFooter}>
      {note ? <Text style={styles.metricNote}>{note}</Text> : null}
    </View>
  </Pressable>;
}

function SectionHeading({ title, detail }: { title: string; detail?: string }) {
  return <View style={styles.sectionHeading}><Text style={styles.sectionTitle}>{title}</Text>{detail ? <Text style={styles.sectionDetail}>{detail}</Text> : null}</View>;
}

function ActionRow({ action, onPress }: { action: OverviewAction; onPress: () => void }) {
  const title = ACTION_LABEL[action.type] ?? 'Công việc cần xử lý';
  const oldest = action.oldest;
  return <View style={styles.actionRow}>
    <View style={styles.actionCopy}>
      <Text style={styles.actionTitle}>{title}</Text>
      <Text style={styles.actionDetail}>{fmtNumber(action.count)} mục{oldest?.code ? ` · cũ nhất ${oldest.code}${oldest.name ? ` ${oldest.name}` : ''}` : ''}{oldest?.waitHours !== null && oldest?.waitHours !== undefined ? ` · chờ ${fmtNumber(oldest.waitHours)} giờ` : ''}</Text>
    </View>
    {action.overThreshold ? <Text style={styles.overThreshold}>Quá hạn xử lý</Text> : null}
    <Pressable accessibilityRole="link" onPress={onPress}><Text style={styles.openButtonText}>Mở ›</Text></Pressable>
  </View>;
}

function InspectionQueueItem({ row, onPress }: { row: z.infer<typeof inspectionQueueRowSchema>; onPress: () => void }) {
  return <View style={styles.actionRow}>
    <Pressable accessibilityRole="link" onPress={onPress} style={styles.actionCopy}>
      <Text style={styles.actionTitle}>{row.taskCode} {row.taskName}</Text>
      <Text style={styles.actionDetail}>{row.pointName} · {row.areaCode} {row.areaName}{row.crewName ? ` · ${row.crewName}` : ''}</Text>
    </Pressable>
    <Text style={[styles.queueWait, row.overdue && styles.dangerText]}>{row.overdue ? 'Quá ngưỡng' : INSPECTION_REQUEST_STATUS_LABEL[row.status]} · {fmtNumber(row.waitingHours)} giờ</Text>
    <Pressable accessibilityRole="link" onPress={onPress}><Text style={styles.openButtonText}>Mở ›</Text></Pressable>
  </View>;
}

function HealthTaskRow({ task, onPress }: { task: HealthTask; onPress: () => void }) {
  return <TaskOverviewRow task={task} onPress={onPress} />;
}

function UpcomingTaskRow({ task, onPress }: { task: UpcomingTask; onPress: () => void }) {
  return <TaskOverviewRow task={task} onPress={onPress} missing={task.missing} />;
}

function TaskOverviewRow({ task, onPress, missing }: { task: HealthTask; onPress: () => void; missing?: string[] }) {
  const progressBadge = overviewProgressBadge(task);
  const reason = task.reason?.type === 'STALE' && task.isStale && !task.lastProgressAt ? null : taskReason(task);
  const lateDays = task.isOverdue ? daysBetween(task.effectiveDueDate, vietnameseToday()) : 0;
  const reasonDetails = [
    reason,
    task.isStale ? task.lastProgressAt ? `Tổ báo lần cuối ${fmtDateTime(task.lastProgressAt)}` : 'Chưa báo tiến độ lần nào' : null,
    task.otherReasons.length > 0 ? `+${fmtNumber(task.otherReasons.length)} lý do khác` : null,
  ].filter((item): item is string => Boolean(item));
  return <Pressable accessibilityRole="link" onPress={onPress} style={styles.taskRow}>
    <View style={styles.taskTopLine}>
      <View style={[styles.taskTitleBlock, styles.taskTitleLine]}>
        <Text style={styles.taskTitle}>{task.code} {task.name}</Text>
        <Text style={styles.mutedText}>{task.crewName ?? 'Chưa có Tổ'} · hạn {fmtDate(task.effectiveDueDate)}{task.isOverdue ? ` · quá ${fmtNumber(lateDays)} ngày` : task.progressLabel === 'BEHIND' && task.behindSince ? ` · chậm từ ${fmtDate(task.behindSince)}` : ''}</Text>
      </View>
    </View>
    {missing?.length ? <Text style={styles.missingText}>{missing.map((item) => MISSING_LABEL[item] ?? item).join(' · ')}</Text> : null}
    <TaskProgress actualPercent={task.actualPercent} plannedPercent={task.plannedPercent} progressLabel={task.progressLabel} cumulativeQuantity={task.cumulativeQuantity} plannedQuantity={task.plannedQuantity} unit={task.unit} planLabel={TASK_PLAN_LABEL} trackWidth={200} />
    {reasonDetails.length > 0 || progressBadge ? <View style={styles.warningLine}>
      {progressBadge ? <Text style={[styles.warningChip, progressBadge.colorName === 'red' ? styles.dangerChip : progressBadge.colorName === 'green' ? styles.successChip : null]}>{progressBadge.label}</Text> : null}
      {reasonDetails.length > 0 ? <Text style={styles.reasonText}>{reasonDetails.join(' · ')}</Text> : null}
    </View> : null}
  </Pressable>;
}

function MatrixCell({ cell, onTask, onList }: { cell: AreaGridCell | undefined; onTask: (taskId: number) => void; onList: (ids: number[]) => void }) {
  if (!cell || cell.taskCount === 0 || !cell.heaviest) {
    return <View style={[styles.matrixCell, styles.emptyMatrixCell]}><Text style={styles.mutedText}>—</Text></View>;
  }
  const task = cell.heaviest;
  const status = TASK_STATUSES.find((candidate) => candidate === task.status);
  const completedCount = COMPLETED_TASK_STATUS ? cell.tasks.filter((item) => item.status === COMPLETED_TASK_STATUS).length : 0;
  const isAllCompleted = completedCount === cell.taskCount;
  const progressBadge = overviewProgressBadge(task);
  const showProgressAlert = Boolean(progressBadge);
  const open = () => cell.taskCount === 1 ? onTask(task.taskId) : onList(cell.tasks.map((item) => item.taskId));
  const cellTone = task.progressLabel === 'OVERDUE'
    ? styles.matrixDangerCell
    : task.progressLabel === 'BEHIND' || task.progressLabel === 'DUE_SOON' ? styles.matrixWarningCell : null;
  return <Pressable accessibilityRole="link" onPress={open} style={[styles.matrixCell, cellTone]}>
    <Text style={styles.matrixCount}>{fmtNumber(cell.taskCount)} việc · {fmtNumber(completedCount)}/{fmtNumber(cell.taskCount)} {COMPLETED_TASK_STATUS ? TASK_STATUS_LABEL[COMPLETED_TASK_STATUS] : ''}</Text>
    {!isAllCompleted ? <View style={styles.matrixMetaLine}>
      {status ? <TaskStatusChip status={status} /> : null}
      {showProgressAlert && progressBadge ? <Text style={[styles.warningChip, progressBadge.colorName === 'red' ? styles.dangerChip : null]}>{progressBadge.label}</Text> : null}
      <Text style={styles.matrixTask}>{task.code}</Text>
    </View> : null}
  </Pressable>;
}

function CrewCell({ label, value, header = false, style }: { label?: string; value?: string; header?: boolean; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.crewCell, style, header && styles.crewHeaderCell]}>
    <Text style={[styles.crewCellText, header && styles.crewHeaderText]}>{header ? label : value}</Text>
  </View>;
}

const taskReason = formatTaskHealthReason;

function vietnameseToday(): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? '01';
  return `${value('year')}-${value('month')}-${value('day')}`;
}

function daysBetween(from: string, to: string): number {
  const fromTime = Date.parse(`${from.slice(0, 10)}T00:00:00Z`);
  const toTime = Date.parse(`${to.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(fromTime) || !Number.isFinite(toTime)) return 0;
  return Math.max(0, Math.floor((toTime - fromTime) / 86_400_000));
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, gap: 14, paddingBottom: 28, backgroundColor: '#FFFFFF' },
  heading: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 20, paddingHorizontal: 2 },
  headingCompact: { alignItems: 'flex-start', flexDirection: 'column' },
  headingCopy: { gap: 2 },
  headingActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 12 },
  title: { color: '#172033', fontFamily: font.family, fontSize: 24, lineHeight: 32, fontWeight: '700' },
  updatedAt: { color: '#64748B', fontFamily: font.family, fontSize: 13, lineHeight: 19 },
  secondaryButton: { minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 4 },
  buttonText: { color: '#1D4ED8', fontFamily: font.family, fontSize: 13, lineHeight: 20, fontWeight: '600' },
  coordinatorScope: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, paddingHorizontal: 2 },
  scopeText: { flexShrink: 1, color: '#475569', fontFamily: font.family, fontSize: 13, lineHeight: 20 },
  filterRow: { flexDirection: 'row', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 },
  filterRowCompact: { alignItems: 'stretch', flexDirection: 'column' },
  filter: { width: 240, minWidth: 180, minHeight: 36, height: 36 },
  metricGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  metricCard: { flexGrow: 1, flexBasis: 150, minWidth: 135, minHeight: 92, justifyContent: 'center', gap: 2, paddingHorizontal: 14, paddingVertical: 10, borderWidth: 1, borderColor: '#D8D8D8', borderRadius: 8, backgroundColor: '#FFFFFF' },
  metricWarning: { borderColor: '#FDBA74', backgroundColor: '#FFF7ED' },
  metricDanger: { borderColor: '#FCA5A5', backgroundColor: '#FEF2F2' },
  metricLabel: { color: '#292929', fontFamily: font.family, fontSize: 13, lineHeight: 19, fontWeight: '600' },
  metricValue: { color: '#292929', fontFamily: font.family, fontSize: 21, lineHeight: 27, fontWeight: '700' },
  metricFooter: { gap: 6 },
  metricNote: { color: '#64748B', fontFamily: font.family, fontSize: 12, lineHeight: 18 },
  panel: { minWidth: 0, gap: 9, padding: 14, borderWidth: 1, borderColor: '#D8D8D8', borderRadius: 8, backgroundColor: '#FFFFFF' },
  actionList: { maxHeight: 275, flexShrink: 1 },
  taskListScroll: { maxHeight: 375, flexShrink: 1 },
  dualPanelRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  dualPanelRowStretch: { alignItems: 'stretch' },
  dualPanelRowCompact: { flexDirection: 'column', alignItems: 'stretch' },
  flexPanel: { flex: 1 },
  sectionHeading: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
  sectionTitle: { color: '#292929', fontFamily: font.family, fontSize: 16, lineHeight: 23, fontWeight: '700' },
  sectionDetail: { color: '#64748B', fontFamily: font.family, fontSize: 12, lineHeight: 18 },
  actionRow: { minHeight: 54, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 12, paddingVertical: 8, borderTopWidth: 1, borderTopColor: '#F1F1F1' },
  actionCopy: { flex: 1, minWidth: 220, gap: 4 },
  actionTitle: { color: '#1E293B', fontFamily: font.family, fontSize: 14, lineHeight: 21, fontWeight: '600' },
  actionDetail: { color: '#64748B', fontFamily: font.family, fontSize: 12, lineHeight: 18 },
  overThreshold: { color: '#B91C1C', fontFamily: font.family, fontSize: 12, lineHeight: 18, fontWeight: '600', borderWidth: 1, borderColor: '#FCA5A5', borderRadius: 5, backgroundColor: '#FEF2F2', paddingHorizontal: 8, paddingVertical: 3 },
  openButtonText: { color: '#1D4ED8', fontFamily: font.family, fontSize: 13, lineHeight: 19, fontWeight: '700' },
  queueWait: { color: '#9A3412', fontFamily: font.family, fontSize: 12, lineHeight: 18, fontWeight: '600' },
  queueGroup: { gap: 2 },
  queueGroupTitle: { color: '#475569', fontFamily: font.family, fontSize: 12, lineHeight: 18, fontWeight: '700', paddingTop: 8 },
  emptyText: { color: '#64748B', fontFamily: font.family, fontSize: 13, lineHeight: 20, paddingVertical: 8 },
  taskRow: { gap: 8, paddingVertical: 12, borderTopWidth: 1, borderTopColor: '#F1F5F9' },
  taskTopLine: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 },
  taskTitleBlock: { flex: 1, minWidth: 0, gap: 3 },
  taskTitleLine: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: 8 },
  taskTitle: { color: '#1E293B', fontFamily: font.family, fontSize: 14, lineHeight: 21, fontWeight: '600' },
  mutedText: { color: '#64748B', fontFamily: font.family, fontSize: 12, lineHeight: 18 },
  progressText: { color: '#475569', fontFamily: font.family, fontSize: 12, lineHeight: 18 },
  warningLine: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  warningChip: { color: '#9A3412', fontFamily: font.family, fontSize: 11, lineHeight: 16, fontWeight: '600', backgroundColor: '#FFEDD5', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2 },
  dangerChip: { color: '#991B1B', backgroundColor: '#FEE2E2' },
  successChip: { color: '#166534', backgroundColor: '#DCFCE7' },
  warningText: { color: '#C2410C' },
  dangerText: { color: '#B91C1C' },
  reasonText: { color: '#475569', fontFamily: font.family, fontSize: 12, lineHeight: 18 },
  missingText: { color: '#92400E', fontFamily: font.family, fontSize: 12, lineHeight: 18 },
  matrixViewport: { width: '100%', maxHeight: 408 },
  matrixScroll: { width: '100%', minWidth: '100%' },
  matrixVerticalScroll: { width: '100%', maxHeight: 408 },
  matrixRow: { width: '100%', flexDirection: 'row', alignItems: 'stretch', borderBottomWidth: 1, borderBottomColor: '#E2E8F0' },
  matrixStickyHeader: { position: 'sticky', top: 0, zIndex: 6 } as unknown as ViewStyle,
  matrixHeaderCell: { width: 220, flexGrow: 1, minHeight: 54, justifyContent: 'center', padding: 10, borderRightWidth: 1, borderRightColor: '#E2E8F0', backgroundColor: '#F8FAFC' },
  matrixHeaderText: { color: '#334155', fontFamily: font.family, fontSize: 12, lineHeight: 18, fontWeight: '700' },
  matrixCell: { width: 220, flexGrow: 1, minHeight: 92, justifyContent: 'center', alignItems: 'flex-start', gap: 5, padding: 10, borderRightWidth: 1, borderRightColor: '#E2E8F0', backgroundColor: '#FFFFFF' },
  areaColumn: { width: 220, flexGrow: 1, alignItems: 'flex-start' },
  stickyAreaColumn: { position: 'sticky', left: 0, zIndex: 3 } as unknown as ViewStyle,
  stickyHeaderArea: { zIndex: 5 },
  stickyAreaCell: { backgroundColor: '#FFFFFF' },
  doneColumn: { width: 280, flexGrow: 1, alignItems: 'flex-start' },
  areaName: { color: '#1E293B', fontFamily: font.family, fontSize: 13, lineHeight: 19, fontWeight: '600' },
  emptyMatrixCell: { backgroundColor: '#F8FAFC' },
  matrixWarningCell: { borderWidth: 2, borderColor: '#F97316', borderRightWidth: 2, borderRightColor: '#F97316', zIndex: 1 },
  matrixDangerCell: { borderWidth: 2, borderColor: '#DC2626', borderRightWidth: 2, borderRightColor: '#DC2626', zIndex: 1 },
  matrixCount: { width: '100%', flexShrink: 1, color: '#64748B', fontFamily: font.family, fontSize: 11, lineHeight: 16 },
  matrixMetaLine: { width: '100%', flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 5 },
  matrixTask: { flexShrink: 1, color: '#475569', fontFamily: font.family, fontSize: 11, lineHeight: 16 },
  groupSummary: { width: '100%', minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 12, borderTopWidth: 1, borderTopColor: '#E2E8F0', backgroundColor: '#F8FAFC' },
  groupSummaryText: { width: 220, minWidth: 220, color: '#334155', fontFamily: font.family, fontSize: 13, lineHeight: 20, fontWeight: '600' },
  stickyGroupLabel: { position: 'sticky', left: 0, zIndex: 2, backgroundColor: '#F8FAFC' } as unknown as ViewStyle,
  groupToggleText: { color: '#1D4ED8', fontFamily: font.family, fontSize: 12, lineHeight: 18, fontWeight: '700' },
  tierSixRow: { flexDirection: 'row', alignItems: 'stretch', gap: 14 },
  tierSixRowCompact: { flexDirection: 'column' },
  summaryScroll: { maxHeight: 250, flexShrink: 1 },
  simpleRow: { paddingVertical: 6, borderTopWidth: 1, borderTopColor: '#F1F5F9' },
  simpleRowTitle: { color: '#334155', fontFamily: font.family, fontWeight: '600' },
  metricDetail: { color: '#64748B', fontFamily: font.family, fontSize: 12, lineHeight: 18 },
  qualitySummary: { alignItems: 'flex-start', gap: 3, padding: 12, borderRadius: 10, backgroundColor: '#F8FAFC' },
  qualityRecentSummary: { color: '#475569', fontFamily: font.family, fontSize: 12, lineHeight: 18 },
  qualityRate: { color: '#1D4ED8', fontFamily: font.family, fontSize: 28, lineHeight: 36, fontWeight: '700' },
  qualitySummaryDetails: { gap: 6 },
  crewViewport: { maxHeight: 240, width: '100%' },
  crewHorizontalContent: { flexGrow: 1, minWidth: '100%' },
  crewVerticalScroll: { width: '100%', minWidth: 1005, maxHeight: 240, flexGrow: 1 },
  crewRow: { width: '100%', minWidth: 1005, minHeight: 48, flexDirection: 'row', alignItems: 'stretch', borderBottomWidth: 1, borderBottomColor: '#E2E8F0' },
  crewHeader: { backgroundColor: '#F8FAFC' },
  crewCell: { width: 125, flexGrow: 1, minHeight: 48, justifyContent: 'center', paddingHorizontal: 10, paddingVertical: 8, borderRightWidth: 1, borderRightColor: '#E2E8F0' },
  crewNameCell: { width: 190, flexGrow: 1 },
  crewLastProgressCell: { width: 190, flexGrow: 1 },
  crewHeaderCell: { backgroundColor: '#F8FAFC' },
  crewCellText: { color: '#334155', fontFamily: font.family, fontSize: 12, lineHeight: 18 },
  crewHeaderText: { fontWeight: '700' },
  qualityRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, paddingVertical: 12, borderTopWidth: 1, borderTopColor: '#F1F5F9' },
  qualityActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  failChip: { color: '#991B1B', fontFamily: font.family, fontSize: 11, lineHeight: 16, fontWeight: '600', borderWidth: 1, borderColor: '#FCA5A5', borderRadius: 5, backgroundColor: '#FEF2F2', paddingHorizontal: 8, paddingVertical: 3 },
  qualityTitle: { color: '#1E293B', fontFamily: font.family, fontSize: 13, lineHeight: 20, fontWeight: '600' },
  crewFootnote: { color: '#64748B', fontFamily: font.family, fontSize: 11, lineHeight: 16 },
  grow: { flex: 1, minWidth: 220, gap: 3 },
  tableText: { color: '#334155', fontFamily: font.family, fontSize: 13, lineHeight: 20 },
  linkText: { color: '#1D4ED8', fontFamily: font.family, fontSize: 13, lineHeight: 20, fontWeight: '600' },
  loading: { minHeight: 120, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 },
  error: { color: '#991B1B', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  state: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
});
