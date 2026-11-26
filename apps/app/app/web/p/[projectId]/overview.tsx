// MH-W21 Bảng tổng quan dự án (Web)
import { useMemo, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import {
  ISSUE_CATEGORIES,
  ISSUE_CATEGORY_LABEL,
  PROGRESS_STEPS,
  PROGRESS_STEP_LABEL,
  PROJECT_STATUS_LABEL,
  SCREENS,
  TASK_STATUSES,
  TASK_STATUS_LABEL,
  type Role,
  type ProjectStatus,
  type TaskStatus,
} from '@vinacon/shared';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { z } from 'zod';
import { downloadExcelExport } from '../../../../src/api/client';
import { useQ } from '../../../../src/api/hooks';
import { fmtDate, fmtDateTime, fmtNumber, fmtQty } from '../../../../src/format';
import { overviewSchema, projectSummarySchema, type OverviewData } from '../../../../src/overview';
import { useSession } from '../../../../src/session';
import { ExcelExportDialog } from '../../../../src/ui/ExcelExportDialog';
import { SelectField, type SelectOption } from '../../../../src/ui/SelectField';
import { TaskStatusChip } from '../../../../src/ui/TaskStatusChip';
import { color, font } from '../../../../src/ui/theme';

export const SCREEN = SCREENS.find((screen) => screen.code === 'MH-W21')!;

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

const ROLE_LABEL: Record<Extract<Role, 'PROJECT_MANAGER' | 'COORDINATOR' | 'QC'>, string> = {
  PROJECT_MANAGER: 'Quản lý dự án',
  COORDINATOR: 'Điều phối viên',
  QC: 'QC',
};

const ACTION_LABEL: Record<string, string> = {
  EXCEPTION_PENDING: 'Ngoại lệ cần xử lý',
  PROJECT_ISSUE: 'Vướng mắc cần xử lý',
  ISSUE_TO_CONFIRM: 'Vướng mắc cần xác nhận',
  CONSECUTIVE_FAIL: 'Công việc kiểm không đạt liên tiếp',
  CATALOG_TO_ISSUE: 'Danh mục chờ ban hành',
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
  const [exportOpen, setExportOpen] = useState(false);
  const [expandedSections, setExpandedSections] = useState<Set<number>>(() => new Set());

  const overviewParams = useMemo(() => ({
    projectId,
    ...(sectionId ? { sectionId: Number(sectionId) } : {}),
    ...(areaId ? { areaId: Number(areaId) } : {}),
    ...(isCoordinatorOnly ? { myAreasOnly: true } : {}),
  }), [projectId, sectionId, areaId, isCoordinatorOnly]);
  const overviewQuery = useQ('OVERVIEW', overviewParams, { enabled: validProjectId && canView });
  const structureQuery = useQ('PROJECT_STRUCTURE', { projectId }, { enabled: validProjectId && canView });
  const projectQuery = useQ('PROJECT', { projectId }, { enabled: validProjectId && canView });
  const overview = overviewSchema.safeParse(overviewQuery.data);
  const data = overview.success ? overview.data : null;
  const structure = structureSchema.safeParse(structureQuery.data);
  const allSections = structure.success ? structure.data.sections.filter((section) => section.isActive) : [];
  const sections = isCoordinatorOnly
    ? allSections.filter((section) => section.areas.some((area) => assignedAreaIds.has(area.id)))
    : allSections;
  const selectedSection = sections.find((section) => String(section.id) === sectionId);
  const areas = (selectedSection?.areas ?? sections.flatMap((section) => section.areas))
    .filter((area) => area.isActive && (!isCoordinatorOnly || assignedAreaIds.has(area.id)));
  const areaOptions: SelectOption[] = [
    { value: '', label: 'Tất cả' },
    ...areas.map((area) => ({ value: String(area.id), label: `${area.code} · ${area.name}` })),
  ];
  const sectionOptions: SelectOption[] = [
    { value: '', label: 'Tất cả' },
    ...sections.map((section) => ({ value: String(section.id), label: `${section.code} · ${section.name}` })),
  ];
  const projectInfo = projectSummarySchema.safeParse(projectQuery.data);
  const project = projectInfo.success ? projectInfo.data.project : null;
  const error = overviewQuery.error ?? structureQuery.error ?? projectQuery.error;
  const parseError = overviewQuery.data !== undefined && !overview.success;
  const projectName = project?.name ?? projectMember?.name ?? 'Dự án';
  const statusLabel = project?.status
    ? PROJECT_STATUS_LABEL[project.status as ProjectStatus] ?? project.status
    : '—';
  const assignedAreaNames = areas.map((area) => `${area.code} ${area.name}`).join(' · ') || 'Chưa có khu vực được phân công';
  const isRefreshing = overviewQuery.isFetching || structureQuery.isFetching || projectQuery.isFetching;
  const sectionsInGrid = useMemo(() => {
    const groups = new Map<number, { sectionId: number; sectionCode: string; sectionName: string; rows: AreaGridRow[] }>();
    for (const row of data?.areaGrid?.rows ?? []) {
      const group = groups.get(row.sectionId) ?? { sectionId: row.sectionId, sectionCode: row.sectionCode, sectionName: row.sectionName, rows: [] };
      group.rows.push(row);
      groups.set(row.sectionId, group);
    }
    return [...groups.values()];
  }, [data?.areaGrid?.rows]);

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
    const scope = isQcOnly
      ? {}
      : {
        ...(sectionId ? { sectionId: Number(sectionId) } : {}),
        ...(areaId ? { areaId: Number(areaId) } : {}),
        ...(isCoordinator ? { myAreasOnly: isCoordinatorOnly } : {}),
      };
    if (isQcOnly) {
      go(taskListPath(), {
        ...params,
        traceFromScreen: 'MH-W21',
        traceTitle: 'Danh sách Công việc',
        traceMetric: metric,
        traceFilters: 'Tất cả khu vực',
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
    go(`/web/p/${projectId}/inspection-queue`, requestIdString ? { requestIds: requestIdString } : {});
  }

  function openAction(action: OverviewAction) {
    const filter = action.filter;
    const ids = typeof filter.ids === 'string' ? filter.ids : '';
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
      openTasks({ ids }, ACTION_LABEL[action.type] ?? 'Công việc cần xử lý');
    } else if (action.oldest) {
      openTask(action.oldest.taskId);
    }
  }

  if (!validProjectId) return <Text style={styles.state}>Không tìm thấy dự án.</Text>;
  if (!canView) return <Text style={styles.state}>Bạn không có quyền xem tổng quan dự án trên Web.</Text>;

  const suspendedStatus = TASK_STATUSES.find((status) => TASK_STATUS_LABEL[status] === 'Tạm dừng');
  const projectDate = project
    ? `${project.plannedStartDate ? fmtDate(project.plannedStartDate) : '—'} – ${project.plannedEndDate ? fmtDate(project.plannedEndDate) : '—'}`
    : '';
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
    void Promise.all([overviewQuery.refetch(), structureQuery.refetch(), projectQuery.refetch()]);
  }

  function toggleSection(section: number) {
    setExpandedSections((current) => {
      const next = new Set(current);
      if (next.has(section)) next.delete(section);
      else next.add(section);
      return next;
    });
  }

  const projectMetricCards = data ? [
    {
      key: 'inProgress', label: 'Đang thực hiện', value: strip.inProgress.count,
      note: strip.inProgress.count === 0 ? 'Không có việc đang thực hiện' : 'Công việc đang thi công',
      onPress: strip.inProgress.count > 0 ? () => openTasks({ ids: strip.inProgress.taskIds.join(',') }, 'Đang thực hiện') : undefined,
    },
    {
      key: 'behind', label: 'Chậm', value: strip.behind.count,
      note: strip.behind.count === 0 ? 'Không có việc chậm' : `gồm ${fmtNumber(strip.behind.lateStartCount)} Bắt đầu trễ`,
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
      tone: strip.blockingIssues.count > 0 ? 'warning' as const : undefined,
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
      key: 'suspended', label: 'Tạm dừng', value: strip.suspended.count,
      note: strip.suspended.count === 0 ? 'Không có việc tạm dừng' : 'Công việc đang tạm dừng',
      onPress: strip.suspended.count > 0 ? () => openTasks({ ...strip.suspended.filter }, 'Công việc tạm dừng') : undefined,
    },
  ] : [];

  const hasQcQueueActions = actions.some((action) => action.type.startsWith('INSPECTION_'));
  const qcQueueAction: OverviewAction | null = isQcOnly && !hasQcQueueActions && strip.inspectionQueue.count > 0 ? {
    role: 'QC', type: 'QC_INSPECTION_QUEUE', count: strip.inspectionQueue.count,
    oldest: null, overThreshold: false,
    filter: { projectId, requestIds: strip.inspectionQueue.requestIds.join(',') },
  } : null;

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={[styles.heading, compact && styles.headingCompact]}>
        <View style={styles.headingCopy}>
          <Text style={styles.title}>Tổng quan dự án</Text>
          <Text style={styles.updatedAt}>{data ? `Số liệu lúc ${fmtDateTime(data.generatedAt)}` : 'Đang cập nhật số liệu…'}</Text>
        </View>
        <View style={styles.headingActions}>
          <Pressable accessibilityRole="button" disabled={isRefreshing} onPress={refresh} style={styles.secondaryButton}>
            {isRefreshing ? <ActivityIndicator size="small" color={color.primary} /> : null}
            <Text style={styles.buttonText}>{isRefreshing ? 'Đang làm mới…' : 'Làm mới'}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => setExportOpen(true)} style={styles.secondaryButton}>
            <Text style={styles.buttonText}>Xuất Excel</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.projectMeta}>
        <Text style={styles.metaText}>{project?.code ? `${project.code} ` : ''}{projectName}{projectDate ? ` · ${projectDate}` : ''}</Text>
        <View style={styles.projectStatus}><Text style={styles.projectStatusText}>{statusLabel.replace(/^Dự án:\s*/, '')}</Text></View>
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
      </View>

      {error ? <Text accessibilityRole="alert" style={styles.error}>{error instanceof Error ? error.message : 'Không tải được tổng quan dự án.'}</Text> : null}
      {parseError ? <Text accessibilityRole="alert" style={styles.error}>Dữ liệu tổng quan chưa đúng định dạng. Hãy làm mới lại trang.</Text> : null}
      {overviewQuery.isLoading && !data ? <View style={styles.loading}><ActivityIndicator color={color.primary} /><Text style={styles.tableText}>Đang tính số liệu dự án…</Text></View> : null}

      {data ? <>
        <View style={styles.tier}>
          <SectionHeading title="Dải tình hình" detail="Số liệu trong phạm vi khu vực đang chọn" />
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
        </View>

        <View style={styles.panel}>
          <SectionHeading title={isQcOnly ? 'Hàng chờ kiểm' : 'Cần anh xử lý'} detail="Nhóm cần ưu tiên theo thời gian chờ và hạn xử lý" />
          {qcQueueAction ? <ActionRow action={qcQueueAction} onPress={() => openQueue(strip.inspectionQueue.requestIds)} /> : null}
          {actions.length === 0 && !qcQueueAction
            ? <Text style={styles.emptyText}>{isQcOnly ? 'Hàng chờ trống' : 'Bạn không có việc nào đang chờ.'}</Text>
            : actions.map((action, index) => <ActionRow key={`${action.role ?? 'ROLE'}-${action.type}-${index}`} action={action} onPress={() => openAction(action)} />)}
        </View>

        <View style={[styles.dualPanelRow, compact && styles.dualPanelRowCompact]}>
          <View style={[styles.panel, styles.flexPanel]}>
            <SectionHeading title={slowTitle} detail={isQcOnly ? 'Các Công việc đã sẵn sàng để gọi kiểm' : 'Tối đa 5 Công việc cần chú ý'} />
            {slowPanelTasks.length === 0
              ? <Text style={styles.emptyText}>Mọi việc đang kịp kế hoạch.</Text>
              : slowPanelTasks.map((task) => <HealthTaskRow key={task.taskId} task={task} onPress={() => openTask(task.taskId)} />)}
          </View>
          <View style={[styles.panel, styles.flexPanel]}>
            <SectionHeading title={isQcOnly ? 'Mốc trước thi công sắp cần kiểm' : 'Sắp tới'} detail="Trong 3 ngày tới" />
            {upcomingTasks.length === 0
              ? <Text style={styles.emptyText}>{isQcOnly ? 'Các mốc trước thi công đã sẵn sàng.' : 'Các việc 3 ngày tới đã sẵn sàng.'}</Text>
              : upcomingTasks.map((task) => <UpcomingTaskRow key={task.taskId} task={task} onPress={() => openTask(task.taskId)} />)}
          </View>
        </View>

        {!isQcOnly && data.areaGrid ? <View style={styles.panel}>
          <SectionHeading title="Tiến độ theo khu vực" detail="Khu vực × Loại công việc" />
          {data.areaGrid.rows.length === 0
            ? <Text style={styles.emptyText}>Chưa có Công việc trong phạm vi lọc.</Text>
            : <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={styles.matrixScroll}>
              <View style={{ minWidth: 220 + data.areaGrid.columns.length * 220 + 280 }}>
                <View style={styles.matrixRow}>
                  <View style={[styles.matrixHeaderCell, styles.areaColumn]}><Text style={styles.matrixHeaderText}>Khu vực</Text></View>
                  {data.areaGrid.columns.map((column) => <View key={column.workTypeId} style={styles.matrixHeaderCell}>
                    <Text style={styles.matrixHeaderText}>{column.code} · {column.name}</Text>
                  </View>)}
                  <View style={[styles.matrixHeaderCell, styles.doneColumn]}><Text style={styles.matrixHeaderText}>Đã xong</Text></View>
                </View>
                {sectionsInGrid.map((group) => {
                  const taskCount = group.rows.reduce((sum, row) => sum + row.cells.reduce((cellSum, cell) => cellSum + cell.taskCount, 0), 0);
                  const isCollapsed = !sectionId && !expandedSections.has(group.sectionId);
                  return <View key={group.sectionId}>
                    {!sectionId ? <Pressable accessibilityRole="button" onPress={() => toggleSection(group.sectionId)} style={styles.groupSummary}>
                      <Text style={styles.groupSummaryText}>{group.sectionCode} {group.sectionName} · {fmtNumber(taskCount)} Công việc · bấm để {isCollapsed ? 'mở' : 'thu gọn'} {isCollapsed ? '›' : '⌄'}</Text>
                    </Pressable> : null}
                    {!isCollapsed ? group.rows.map((row) => <View key={row.areaId} style={styles.matrixRow}>
                      <View style={[styles.matrixCell, styles.areaColumn]}>
                        <Text style={styles.areaName}>{row.areaCode} {row.areaName}</Text>
                        <Text style={styles.mutedText}>{row.sectionCode} {row.sectionName}</Text>
                      </View>
                      {data.areaGrid!.columns.map((column) => {
                        const cell = row.cells.find((candidate) => candidate.workTypeId === column.workTypeId);
                        return <MatrixCell key={`${row.areaId}-${column.workTypeId}`} cell={cell} onTask={openTask} onList={(ids) => openTasks({ sectionId: row.sectionId, areaId: row.areaId, workTypeId: column.workTypeId, ids: ids.join(',') }, 'Công việc theo khu vực')} />;
                      })}
                      <View style={[styles.matrixCell, styles.doneColumn]}>
                        <Text style={styles.tableText}>Thi công {fmtNumber(row.done.constructed)}/{fmtNumber(row.done.total)}</Text>
                        <Text style={styles.tableText}>Đạt {fmtNumber(row.done.passed)}/{fmtNumber(row.done.total)}</Text>
                        <Text style={styles.tableText}>Hoàn tất {fmtNumber(row.done.completed)}/{fmtNumber(row.done.total)}</Text>
                      </View>
                    </View>) : null}
                  </View>;
                })}
              </View>
            </ScrollView>}
        </View> : null}

        {isQcOnly ? <View style={styles.panel}>
          <SectionHeading title="Chất lượng gần đây" detail="Các lần kiểm gần nhất có kết quả Không đạt" />
          {(quality?.recentFails ?? []).length === 0
            ? <Text style={styles.emptyText}>Chưa có lần kiểm Không đạt gần đây.</Text>
            : quality?.recentFails?.map((item) => <Pressable key={item.inspectionId} accessibilityRole="link" onPress={() => openTask(item.taskId)} style={styles.qualityRow}>
              <View style={styles.grow}>
                <Text style={styles.qualityTitle}>{item.code} · {item.name}</Text>
                <Text style={styles.mutedText}>{item.criterion ?? 'Chưa có tiêu chí'} · {item.crewName ?? 'Chưa có Tổ'}</Text>
              </View>
              <Text style={styles.mutedText}>{fmtDateTime(item.recordedAt)}</Text>
            </Pressable>)}
        </View> : <View style={[styles.tierSixRow, compact && styles.tierSixRowCompact]}>
          <View style={[styles.panel, styles.flexPanel]}>
            <SectionHeading title="Khối lượng theo công tác" />
            {(data.quantities ?? []).length === 0
              ? <Text style={styles.emptyText}>Chưa có Công việc khai báo khối lượng.</Text>
              : data.quantities?.map((item) => <Pressable key={`${item.workTypeId}-${item.unit ?? ''}`} accessibilityRole="link" onPress={() => openTasks({ ...item.filter }, 'Khối lượng theo công tác')} style={styles.simpleRow}>
                <Text style={styles.tableText}>{item.workTypeCode} · {item.workTypeName}</Text>
                <Text style={styles.metricDetail}>{fmtQty(item.cumulativeQuantity, item.plannedQuantity, item.unit ?? 'đơn vị')} · {fmtNumber(item.reportedTasks)}/{fmtNumber(item.plannedTasks)} việc có báo khối lượng</Text>
              </Pressable>)}
          </View>
          <View style={[styles.panel, styles.flexPanel]}>
            <SectionHeading title="Chất lượng tuần này" detail={`${fmtDate(quality?.firstPassRateThisWeek.weekStart ?? data.firstPassRateThisWeek.weekStart)} – ${fmtDate(quality?.firstPassRateThisWeek.weekEnd ?? data.firstPassRateThisWeek.weekEnd)}`} />
            <Pressable accessibilityRole="link" onPress={() => router.push(`/web/p/${projectId}/reports/quality` as never)} style={styles.qualitySummary}>
              <Text style={styles.qualityRate}>{quality?.firstPassRateThisWeek.rate === null || quality?.firstPassRateThisWeek.rate === undefined ? 'Chưa có' : `${fmtNumber(quality.firstPassRateThisWeek.rate)}%`}</Text>
              <Text style={styles.tableText}>Đạt ở lần kiểm đầu</Text>
              <Text style={styles.metricDetail}>{fmtNumber(quality?.firstPassRateThisWeek.passedCount ?? data.firstPassRateThisWeek.passedCount)}/{fmtNumber(quality?.firstPassRateThisWeek.totalCount ?? data.firstPassRateThisWeek.totalCount)} lần kiểm</Text>
            </Pressable>
            <View style={styles.qualitySummaryDetails}>
              <Text style={styles.tableText}>Không đạt trong tuần: {fmtNumber(quality?.failsThisWeek ?? 0)}</Text>
              <Text style={styles.tableText}>Công việc không đạt liên tiếp: {fmtNumber(quality?.consecutiveFailTasks.length ?? 0)}</Text>
            </View>
          </View>
          <View style={[styles.panel, styles.flexPanel]}>
            <SectionHeading title="Theo Tổ" />
            {(data.crews ?? []).length === 0
              ? <Text style={styles.emptyText}>Chưa có số liệu theo Tổ.</Text>
              : data.crews?.map((crew) => <Pressable key={crew.crewId} accessibilityRole="link" onPress={() => openTasks({ ...crew.filter }, 'Công việc theo Tổ')} style={styles.simpleRow}>
                <Text style={styles.tableText}>{crew.crewCode} · {crew.crewName}</Text>
                <Text style={styles.metricDetail}>Đang thực hiện {fmtNumber(crew.inProgress)} · Chậm hoặc quá hạn {fmtNumber(crew.behindOrOverdue)} · Vướng mắc {fmtNumber(crew.openIssues)}</Text>
                <Text style={styles.metricDetail}>Không đạt trong 7 ngày: {fmtNumber(crew.failsLast7Days)}{crew.lastProgressAt ? ` · Cập nhật ${fmtDateTime(crew.lastProgressAt)}` : ''}</Text>
              </Pressable>)}
          </View>
        </View>}
      </> : null}

      <ExcelExportDialog
        visible={exportOpen}
        reportTitle="Bảng tổng quan"
        filterSummary={`Hạng mục: ${sectionOptions.find((option) => option.value === sectionId)?.label ?? 'Tất cả'}; Khu vực: ${areaOptions.find((option) => option.value === areaId)?.label ?? 'Tất cả'}${isCoordinatorOnly ? '; Phạm vi khu vực phụ trách' : ''}`}
        onCancel={() => setExportOpen(false)}
        onExport={() => downloadExcelExport({
          projectId,
          report: 'overview',
          ...(sectionId ? { sectionId: Number(sectionId) } : {}),
          ...(areaId ? { areaId: Number(areaId) } : {}),
          ...(isCoordinatorOnly ? { myAreasOnly: true } : {}),
        })}
      />
    </ScrollView>
  );
}

function MetricCard({ label, value, note, tone, onPress }: { label: string; value: string; note: string; tone?: 'warning' | 'danger'; onPress?: () => void }) {
  return <Pressable accessibilityRole={onPress ? 'button' : undefined} disabled={!onPress} onPress={onPress} style={[styles.metricCard, tone === 'warning' && styles.metricWarning, tone === 'danger' && styles.metricDanger]}>
    <Text style={styles.metricLabel}>{label}</Text>
    <Text style={[styles.metricValue, tone === 'warning' && styles.warningText, tone === 'danger' && styles.dangerText]}>{value}</Text>
    <View style={styles.metricFooter}>
      <Text style={styles.metricNote}>{note}</Text>
      <Text style={styles.metricLink}>Mở danh sách ›</Text>
    </View>
  </Pressable>;
}

function SectionHeading({ title, detail }: { title: string; detail?: string }) {
  return <View style={styles.sectionHeading}><Text style={styles.sectionTitle}>{title}</Text>{detail ? <Text style={styles.sectionDetail}>{detail}</Text> : null}</View>;
}

function ActionRow({ action, onPress }: { action: OverviewAction; onPress: () => void }) {
  const role = action.role && action.role in ROLE_LABEL ? ROLE_LABEL[action.role as keyof typeof ROLE_LABEL] : 'Dự án';
  const title = ACTION_LABEL[action.type] ?? 'Công việc cần xử lý';
  const oldest = action.oldest;
  return <View style={styles.actionRow}>
    <View style={styles.actionCopy}>
      <View style={styles.actionTitleRow}>
        <Text style={styles.actionTitle}>{title}</Text>
        <Text style={styles.roleBadge}>{role}</Text>
      </View>
      <Text style={styles.actionDetail}>{fmtNumber(action.count)} mục{oldest?.code ? ` · cũ nhất ${oldest.code}${oldest.name ? ` ${oldest.name}` : ''}` : ''}{oldest?.waitHours !== null && oldest?.waitHours !== undefined ? ` · chờ ${fmtNumber(oldest.waitHours)} giờ` : ''}</Text>
    </View>
    {action.overThreshold ? <Text style={styles.overThreshold}>Quá hạn xử lý</Text> : null}
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.openButton}><Text style={styles.openButtonText}>Mở ›</Text></Pressable>
  </View>;
}

function HealthTaskRow({ task, onPress }: { task: HealthTask; onPress: () => void }) {
  return <TaskOverviewRow task={task} onPress={onPress} />;
}

function UpcomingTaskRow({ task, onPress }: { task: UpcomingTask; onPress: () => void }) {
  return <TaskOverviewRow task={task} onPress={onPress} missing={task.missing} />;
}

function TaskOverviewRow({ task, onPress, missing }: { task: HealthTask; onPress: () => void; missing?: string[] }) {
  const status = TASK_STATUSES.find((candidate) => candidate === task.status);
  const isRework = Boolean(status && TASK_STATUS_LABEL[status] === 'Yêu cầu làm lại');
  const nearDoneStep = PROGRESS_STEPS.find((step) => PROGRESS_STEP_LABEL[step] === 'Hoàn tất');
  const actualPercent = task.actualPercent === null ? null : Math.max(0, Math.min(100, task.actualPercent));
  const plannedPercent = task.plannedPercent === null ? null : Math.max(0, Math.min(100, task.plannedPercent));
  const alertLabels = [
    ...(task.isOverdue ? ['Quá hạn'] : []),
    ...(!task.isOverdue && task.progressLabel === 'BEHIND' ? ['Chậm'] : []),
    ...(task.lateStart ? ['Bắt đầu trễ'] : []),
    ...(task.isDueSoon ? ['Sắp đến hạn'] : []),
  ];
  const reason = taskReason(task);
  const lateDays = task.isOverdue ? daysBetween(task.effectiveDueDate, vietnameseToday()) : 0;
  const progressLine = isRework
    ? `Làm lại lần ${fmtNumber(task.reworkCount)}`
    : task.progressStep === nearDoneStep
      ? 'Gần xong'
      : actualPercent === null
        ? 'Chưa cập nhật tiến độ'
        : `${fmtNumber(actualPercent)}% · kế hoạch ${plannedPercent === null ? 'chưa có' : `${fmtNumber(plannedPercent)}%`}`;
  return <Pressable accessibilityRole="link" onPress={onPress} style={styles.taskRow}>
    <View style={styles.taskTopLine}>
      <View style={styles.taskTitleBlock}>
        <Text style={styles.taskTitle}>{task.code} · {task.name}</Text>
        <Text style={styles.mutedText}>{task.crewName ?? 'Chưa có Tổ'} · hạn {fmtDate(task.effectiveDueDate)}{task.isOverdue ? ` · quá ${fmtNumber(lateDays)} ngày` : task.progressLabel === 'BEHIND' && task.behindSince ? ` · chậm từ ${fmtDate(task.behindSince)}` : ''}</Text>
      </View>
      {status ? <TaskStatusChip status={status as TaskStatus} /> : null}
    </View>
    {missing?.length ? <Text style={styles.missingText}>{missing.map((item) => MISSING_LABEL[item] ?? item).join(' · ')}</Text> : null}
    {!isRework && actualPercent !== null ? <View style={styles.progressLine}>
      <View style={styles.progressTrack}><View style={[styles.progressFill, { width: `${actualPercent}%` }]} /></View>
      <Text style={styles.progressText}>{progressLine}</Text>
      {task.unit && task.plannedQuantity !== null ? <Text style={styles.progressText}>{fmtQty(task.cumulativeQuantity, task.plannedQuantity, task.unit)}</Text> : null}
    </View> : <Text style={styles.progressText}>{progressLine}</Text>}
    {alertLabels.length > 0 || reason || task.isStale ? <View style={styles.warningLine}>
      {alertLabels.map((label) => <Text key={label} style={[styles.warningChip, label === 'Quá hạn' && styles.dangerChip]}>{label}</Text>)}
      {reason ? <Text style={styles.reasonText}>{reason}</Text> : null}
      {task.otherReasons.length > 0 ? <Text style={styles.mutedText}>+{fmtNumber(task.otherReasons.length)}</Text> : null}
      {task.isStale ? <Text style={styles.mutedText}>· Tổ báo lần cuối {task.lastProgressAt ? fmtDateTime(task.lastProgressAt) : 'chưa có'}</Text> : null}
    </View> : null}
  </Pressable>;
}

function MatrixCell({ cell, onTask, onList }: { cell: AreaGridCell | undefined; onTask: (taskId: number) => void; onList: (ids: number[]) => void }) {
  if (!cell || cell.taskCount === 0 || !cell.heaviest) {
    return <View style={[styles.matrixCell, styles.emptyMatrixCell]}><Text style={styles.mutedText}>—</Text></View>;
  }
  const task = cell.heaviest;
  const status = TASK_STATUSES.find((candidate) => candidate === task.status);
  const warning = cell.tasks.some((item) => item.progressLabel === 'OVERDUE');
  const behind = !warning && cell.tasks.some((item) => item.progressLabel === 'BEHIND');
  const open = () => cell.taskCount === 1 ? onTask(task.taskId) : onList(cell.tasks.map((item) => item.taskId));
  return <Pressable accessibilityRole="link" onPress={open} style={[styles.matrixCell, warning && styles.matrixDangerCell, behind && styles.matrixWarningCell]}>
    <Text style={styles.matrixCount}>{fmtNumber(cell.taskCount)} việc</Text>
    {status ? <TaskStatusChip status={status as TaskStatus} /> : <Text style={styles.tableText}>{task.status}</Text>}
    {status && TASK_STATUS_LABEL[status] === 'Đang thực hiện' && typeof task.actualPercent === 'number' ? <Text style={styles.progressText}>{fmtNumber(task.actualPercent)}%</Text> : null}
    <Text style={styles.matrixTask} numberOfLines={2}>{task.code} · {task.name}</Text>
  </Pressable>;
}

function taskReason(task: HealthTask): string | null {
  if (!task.reason || task.reason.type === 'UNKNOWN') return task.needsAttention || task.progressLabel === 'BEHIND' || task.isOverdue ? 'Chậm chưa rõ lý do' : null;
  const category = ISSUE_CATEGORIES.find((item) => item === task.reason?.category);
  const label = category ? ISSUE_CATEGORY_LABEL[category] : null;
  const text = [label, task.reason.content, task.reason.criterion].filter((item): item is string => Boolean(item)).join(': ');
  const detail = [
    text,
    task.reason.openDays === undefined ? null : `mở ${fmtNumber(task.reason.openDays)} ngày`,
    task.reason.waitHours === undefined ? null : `chờ ${fmtNumber(task.reason.waitHours)} giờ`,
    task.reason.handlerName ? `${task.reason.handlerName} đang xử lý` : null,
  ].filter((item): item is string => Boolean(item));
  return detail.length > 0 ? detail.join(' · ') : 'Chậm chưa rõ lý do';
}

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
  page: { flexGrow: 1, gap: 18, paddingBottom: 28, backgroundColor: '#F8FAFC' },
  heading: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 20, paddingHorizontal: 2 },
  headingCompact: { alignItems: 'flex-start', flexDirection: 'column' },
  headingCopy: { gap: 2 },
  headingActions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  title: { color: '#172033', fontFamily: font.family, fontSize: 24, lineHeight: 32, fontWeight: '700' },
  updatedAt: { color: '#64748B', fontFamily: font.family, fontSize: 13, lineHeight: 19 },
  secondaryButton: { minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 14, borderWidth: 1, borderColor: '#CBD5E1', borderRadius: 9, backgroundColor: '#FFFFFF' },
  buttonText: { color: '#1E293B', fontFamily: font.family, fontSize: 13, lineHeight: 20, fontWeight: '600' },
  projectMeta: { minHeight: 34, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 12 },
  metaText: { color: '#475569', fontFamily: font.family, fontSize: 14, lineHeight: 21 },
  projectStatus: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 16, backgroundColor: '#DBEAFE' },
  projectStatusText: { color: '#1D4ED8', fontFamily: font.family, fontSize: 12, lineHeight: 18, fontWeight: '600' },
  coordinatorScope: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, paddingHorizontal: 14, paddingVertical: 12, borderWidth: 1, borderColor: '#BFDBFE', borderRadius: 10, backgroundColor: '#EFF6FF' },
  scopeText: { flexShrink: 1, color: '#1E3A8A', fontFamily: font.family, fontSize: 13, lineHeight: 20 },
  filterRow: { flexDirection: 'row', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 },
  filterRowCompact: { alignItems: 'stretch', flexDirection: 'column' },
  filter: { width: 240, minWidth: 180, minHeight: 36, height: 36 },
  tier: { gap: 10 },
  metricGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  metricCard: { flexGrow: 1, flexBasis: 175, minWidth: 155, minHeight: 145, justifyContent: 'space-between', gap: 12, padding: 15, borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 12, backgroundColor: '#FFFFFF' },
  metricWarning: { borderColor: '#FDBA74', backgroundColor: '#FFF7ED' },
  metricDanger: { borderColor: '#FCA5A5', backgroundColor: '#FEF2F2' },
  metricLabel: { color: '#475569', fontFamily: font.family, fontSize: 13, lineHeight: 20, fontWeight: '600' },
  metricValue: { color: '#1D4ED8', fontFamily: font.family, fontSize: 30, lineHeight: 38, fontWeight: '700' },
  metricFooter: { gap: 6 },
  metricNote: { color: '#64748B', fontFamily: font.family, fontSize: 12, lineHeight: 18 },
  metricLink: { color: '#1D4ED8', fontFamily: font.family, fontSize: 12, lineHeight: 18, fontWeight: '600' },
  panel: { minWidth: 0, gap: 12, padding: 16, borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 12, backgroundColor: '#FFFFFF' },
  dualPanelRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 14 },
  dualPanelRowCompact: { flexDirection: 'column' },
  flexPanel: { flex: 1 },
  sectionHeading: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
  sectionTitle: { color: '#172033', fontFamily: font.family, fontSize: 17, lineHeight: 25, fontWeight: '700' },
  sectionDetail: { color: '#64748B', fontFamily: font.family, fontSize: 12, lineHeight: 18 },
  actionRow: { minHeight: 64, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 12, paddingVertical: 12, borderTopWidth: 1, borderTopColor: '#F1F5F9' },
  actionCopy: { flex: 1, minWidth: 220, gap: 4 },
  actionTitleRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  actionTitle: { color: '#1E293B', fontFamily: font.family, fontSize: 14, lineHeight: 21, fontWeight: '600' },
  roleBadge: { color: '#475569', fontFamily: font.family, fontSize: 11, lineHeight: 16, fontWeight: '600', backgroundColor: '#F1F5F9', borderRadius: 12, paddingHorizontal: 8, paddingVertical: 2 },
  actionDetail: { color: '#64748B', fontFamily: font.family, fontSize: 12, lineHeight: 18 },
  overThreshold: { color: '#B91C1C', fontFamily: font.family, fontSize: 12, lineHeight: 18, fontWeight: '600' },
  openButton: { minHeight: 34, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 8, backgroundColor: '#EFF6FF' },
  openButtonText: { color: '#1D4ED8', fontFamily: font.family, fontSize: 13, lineHeight: 19, fontWeight: '700' },
  emptyText: { color: '#64748B', fontFamily: font.family, fontSize: 13, lineHeight: 20, paddingVertical: 8 },
  taskRow: { gap: 8, paddingVertical: 12, borderTopWidth: 1, borderTopColor: '#F1F5F9' },
  taskTopLine: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 },
  taskTitleBlock: { flex: 1, minWidth: 0, gap: 3 },
  taskTitle: { color: '#1E293B', fontFamily: font.family, fontSize: 14, lineHeight: 21, fontWeight: '600' },
  mutedText: { color: '#64748B', fontFamily: font.family, fontSize: 12, lineHeight: 18 },
  progressLine: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 9 },
  progressTrack: { width: 200, maxWidth: '100%', height: 6, overflow: 'hidden', borderRadius: 4, backgroundColor: '#E2E8F0' },
  progressFill: { height: 6, borderRadius: 4, backgroundColor: '#2563EB' },
  progressText: { color: '#475569', fontFamily: font.family, fontSize: 12, lineHeight: 18 },
  warningLine: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  warningChip: { color: '#9A3412', fontFamily: font.family, fontSize: 11, lineHeight: 16, fontWeight: '600', backgroundColor: '#FFEDD5', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2 },
  dangerChip: { color: '#991B1B', backgroundColor: '#FEE2E2' },
  warningText: { color: '#C2410C' },
  dangerText: { color: '#B91C1C' },
  reasonText: { color: '#475569', fontFamily: font.family, fontSize: 12, lineHeight: 18 },
  missingText: { color: '#92400E', fontFamily: font.family, fontSize: 12, lineHeight: 18 },
  matrixScroll: { minWidth: '100%' },
  matrixRow: { flexDirection: 'row', alignItems: 'stretch', borderBottomWidth: 1, borderBottomColor: '#E2E8F0' },
  matrixHeaderCell: { width: 220, minHeight: 54, justifyContent: 'center', padding: 10, borderRightWidth: 1, borderRightColor: '#E2E8F0', backgroundColor: '#F8FAFC' },
  matrixHeaderText: { color: '#334155', fontFamily: font.family, fontSize: 12, lineHeight: 18, fontWeight: '700' },
  matrixCell: { width: 220, minHeight: 92, justifyContent: 'center', alignItems: 'flex-start', gap: 5, padding: 10, borderRightWidth: 1, borderRightColor: '#E2E8F0', backgroundColor: '#FFFFFF' },
  areaColumn: { width: 220, alignItems: 'flex-start' },
  doneColumn: { width: 280, alignItems: 'flex-start' },
  areaName: { color: '#1E293B', fontFamily: font.family, fontSize: 13, lineHeight: 19, fontWeight: '600' },
  emptyMatrixCell: { backgroundColor: '#F8FAFC' },
  matrixWarningCell: { borderTopWidth: 2, borderTopColor: '#F97316' },
  matrixDangerCell: { borderTopWidth: 2, borderTopColor: '#DC2626' },
  matrixCount: { color: '#64748B', fontFamily: font.family, fontSize: 11, lineHeight: 16 },
  matrixTask: { color: '#475569', fontFamily: font.family, fontSize: 11, lineHeight: 16 },
  groupSummary: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, borderTopWidth: 1, borderTopColor: '#E2E8F0', backgroundColor: '#F8FAFC' },
  groupSummaryText: { color: '#334155', fontFamily: font.family, fontSize: 13, lineHeight: 20, fontWeight: '600' },
  tierSixRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 14 },
  tierSixRowCompact: { flexDirection: 'column' },
  simpleRow: { gap: 4, paddingVertical: 10, borderTopWidth: 1, borderTopColor: '#F1F5F9' },
  metricDetail: { color: '#64748B', fontFamily: font.family, fontSize: 12, lineHeight: 18 },
  qualitySummary: { alignItems: 'flex-start', gap: 3, padding: 12, borderRadius: 10, backgroundColor: '#F8FAFC' },
  qualityRate: { color: '#1D4ED8', fontFamily: font.family, fontSize: 28, lineHeight: 36, fontWeight: '700' },
  qualitySummaryDetails: { gap: 6 },
  qualityRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, paddingVertical: 12, borderTopWidth: 1, borderTopColor: '#F1F5F9' },
  qualityTitle: { color: '#1E293B', fontFamily: font.family, fontSize: 13, lineHeight: 20, fontWeight: '600' },
  grow: { flex: 1, minWidth: 220, gap: 3 },
  tableText: { color: '#334155', fontFamily: font.family, fontSize: 13, lineHeight: 20 },
  linkText: { color: '#1D4ED8', fontFamily: font.family, fontSize: 13, lineHeight: 20, fontWeight: '600' },
  loading: { minHeight: 120, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 },
  error: { color: '#991B1B', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  state: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
});
