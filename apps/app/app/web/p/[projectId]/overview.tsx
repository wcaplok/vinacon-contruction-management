// MH-W21 Bảng tổng quan dự án (Web)
import { useMemo, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import {
  ISSUE_LEVELS,
  ISSUE_LEVEL_LABEL,
  PROJECT_STATUS_LABEL,
  TASK_STATUSES,
  TASK_STATUS_LABEL,
  SCREENS,
  type IssueLevel,
  type ProjectStatus,
  type TaskStatus,
} from '@vinacon/shared';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { z } from 'zod';
import { downloadExcelExport } from '../../../../src/api/client';
import { useQ } from '../../../../src/api/hooks';
import { fmtDate, fmtDateTime, fmtNumber } from '../../../../src/format';
import { overviewSchema, projectSummarySchema, type OverviewData } from '../../../../src/overview';
import { useSession } from '../../../../src/session';
import { DataTable, type DataColumn } from '../../../../src/ui/DataTable';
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

type AreaSummary = OverviewData['completionByArea'][number];
type StatusRow = { status: TaskStatus; count: number };
type IssueLevelRow = { level: IssueLevel; openCount: number; overdueCount: number };

export default function WebProjectOverviewScreen() {
  const { projectId: rawProjectId } = useLocalSearchParams<{ projectId: string }>();
  const projectId = Number(rawProjectId);
  const validProjectId = Number.isSafeInteger(projectId) && projectId > 0;
  const { width } = useWindowDimensions();
  const compact = width < 1120;
  const { me } = useSession();
  const projectMember = me?.projects.find((item) => item.id === projectId);
  const canView = Boolean(projectMember?.roles.some((role) => ['PROJECT_MANAGER', 'COORDINATOR', 'QC'].includes(role)))
    && me?.channel === 'WEB';
  const isCoordinator = Boolean(projectMember?.roles.includes('COORDINATOR'));
  const canOpenTaskList = Boolean(projectMember?.roles.includes('PROJECT_MANAGER') || projectMember?.roles.includes('COORDINATOR'));
  const canOpenIssueList = canOpenTaskList;
  const allowedAreaIds = new Set(projectMember?.areaIds ?? []);
  const [sectionId, setSectionId] = useState('');
  const [areaId, setAreaId] = useState('');
  const [exportOpen, setExportOpen] = useState(false);

  const overviewParams = useMemo(() => ({
    projectId,
    ...(sectionId ? { sectionId: Number(sectionId) } : {}),
    ...(areaId ? { areaId: Number(areaId) } : {}),
    ...(isCoordinator ? { myAreasOnly: true } : {}),
  }), [projectId, sectionId, areaId, isCoordinator]);
  const overviewQuery = useQ('OVERVIEW', overviewParams, { enabled: validProjectId && canView });
  const structureQuery = useQ('PROJECT_STRUCTURE', { projectId }, { enabled: validProjectId && canView });
  const projectQuery = useQ('PROJECT', { projectId }, { enabled: validProjectId && canView });
  const overview = overviewSchema.safeParse(overviewQuery.data);
  const data = overview.success ? overview.data : null;
  const structure = structureSchema.safeParse(structureQuery.data);
  const allSections = structure.success ? structure.data.sections.filter((section) => section.isActive) : [];
  const sections = isCoordinator
    ? allSections.filter((section) => section.areas.some((area) => allowedAreaIds.has(area.id)))
    : allSections;
  const selectedSection = sections.find((section) => String(section.id) === sectionId);
  const areas = (selectedSection?.areas ?? sections.flatMap((section) => section.areas))
    .filter((area) => area.isActive && (!isCoordinator || allowedAreaIds.has(area.id)));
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
    const statusRows: StatusRow[] = data
      ? TASK_STATUSES.map((status) => ({ status, count: data.tasksByStatus[status] ?? 0 })).filter((row) => row.count > 0)
    : [];
  const issueLevelRows: IssueLevelRow[] = data
    ? ISSUE_LEVELS.map((level) => ({
      level,
      openCount: data.openIssuesByLevel[level] ?? 0,
      overdueCount: data.overdueIssuesByLevel[level] ?? 0,
    }))
    : [];
  const projectName = project?.name ?? projectMember?.name ?? 'Dự án';
  const statusLabel = project?.status
    ? PROJECT_STATUS_LABEL[project.status as ProjectStatus] ?? project.status
    : '—';
  const error = overviewQuery.error ?? structureQuery.error ?? projectQuery.error;

  function go(path: string, params: Record<string, string | number | undefined>) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== '') query.set(key, String(value));
    router.push(`${path}${query.size ? `?${query.toString()}` : ''}` as never);
  }

  function openTasks(
    params: Record<string, string | number | undefined>,
    traceMetric: string,
    traceFilters?: string,
  ) {
    if (!isCoordinator && !projectMember?.roles.includes('PROJECT_MANAGER')) return;
    const selectedArea = areas.find((area) => String(area.id) === areaId);
    const currentFilters = `Hạng mục ${selectedSection ? `${selectedSection.code} ${selectedSection.name}` : 'Tất cả'}, Khu vực ${selectedArea ? `${selectedArea.code} ${selectedArea.name}` : 'Tất cả'}`;
    go(`/web/p/${projectId}/trace`, {
      ...(sectionId ? { sectionId: Number(sectionId) } : {}),
      ...(areaId ? { areaId: Number(areaId) } : {}),
      ...(isCoordinator ? { myAreasOnly: 'true' } : {}),
      traceFromScreen: 'MH-W21',
      traceTitle: 'Danh sách Công việc',
      traceMetric,
      traceFilters: traceFilters ?? currentFilters,
      ...params,
    });
  }

  function openIssues(ids: number[], level?: IssueLevel) {
    if (!projectMember?.roles.some((role) => role === 'PROJECT_MANAGER' || role === 'COORDINATOR') || ids.length === 0) return;
    go(`/web/p/${projectId}/issues`, {
      ...(level ? { level } : {}),
      ids: ids.join(','),
    });
  }

  function openQueue() {
    if (projectMember?.roles.includes('QC')) {
      if (data && data.queueRequestIds.length > 0) {
        go(`/web/p/${projectId}/inspection-queue`, { requestIds: data.queueRequestIds.join(',') });
      } else {
        router.push(`/web/p/${projectId}/inspection-queue` as never);
      }
      return;
    }
    if (data) openTasks({ ids: data.queueTaskIds.join(',') }, 'Hàng chờ QC');
  }

  if (!validProjectId) return <Text style={styles.state}>Không tìm thấy dự án.</Text>;
  if (!canView) return <Text style={styles.state}>Bạn không có quyền xem tổng quan dự án trên Web.</Text>;

  const completedStatus = TASK_STATUSES.find((status) => TASK_STATUS_LABEL[status] === 'Hoàn tất');
  const completedCount = completedStatus ? data?.tasksByStatus[completedStatus] ?? 0 : 0;
  const activeCount = data ? data.totalTaskCount - data.cancelledTaskCount : 0;
  const projectDate = project
    ? `${project.plannedStartDate ? fmtDate(project.plannedStartDate) : '—'} – ${project.plannedEndDate ? fmtDate(project.plannedEndDate) : '—'}`
    : '';

  const statusColumns: DataColumn<StatusRow>[] = [
    { key: 'status', label: 'Trạng thái', width: 280, sortValue: (row) => TASK_STATUS_LABEL[row.status], render: (row) => <TaskStatusChip status={row.status} /> },
    {
      key: 'count', label: 'Số Công việc', width: 140,
      sortValue: (row) => row.count,
      render: (row) => canOpenTaskList
        ? <Pressable accessibilityRole="button" onPress={() => openTasks({ status: row.status }, 'Công việc theo trạng thái')}><Text style={styles.linkText}>{fmtNumber(row.count)}</Text></Pressable>
        : <Text style={styles.tableValue}>{fmtNumber(row.count)}</Text>,
    },
  ];
  const issueColumns: DataColumn<IssueLevelRow>[] = [
      { key: 'level', label: 'Cấp', width: 170, sortValue: (row) => ISSUE_LEVEL_LABEL[row.level], render: (row) => <Text style={styles.tableText}>{ISSUE_LEVEL_LABEL[row.level]}</Text> },
    {
        key: 'open', label: 'Đang mở', width: 110,
      sortValue: (row) => row.openCount,
      render: (row) => canOpenIssueList && row.openCount > 0
        ? <Pressable accessibilityRole="button" onPress={() => openIssues(data?.openIssueIdsByLevel[row.level] ?? [], row.level)}><Text style={styles.linkText}>{fmtNumber(row.openCount)}</Text></Pressable>
        : <Text style={styles.tableValue}>{fmtNumber(row.openCount)}</Text>,
    },
    {
        key: 'overdue', label: 'Quá hạn', width: 110,
      sortValue: (row) => row.overdueCount,
      render: (row) => canOpenIssueList && row.overdueCount > 0
        ? <Pressable accessibilityRole="button" onPress={() => openIssues(data?.overdueIssueIdsByLevel[row.level] ?? [], row.level)}><Text style={styles.alertLink}>{fmtNumber(row.overdueCount)}</Text></Pressable>
        : <Text style={[styles.tableValue, row.overdueCount > 0 && styles.alertText]}>{fmtNumber(row.overdueCount)}</Text>,
    },
  ];
  const areaColumns: DataColumn<AreaSummary>[] = [
    {
      key: 'area', label: 'Khu vực', width: 190,
      sortValue: (row) => row.areaCode,
      render: (row) => <Text style={styles.tableText}>{row.areaCode} {row.areaName}</Text>,
    },
    { key: 'section', label: 'Hạng mục', width: 200, sortValue: (row) => row.sectionCode, render: (row) => <Text style={styles.tableText}>{row.sectionCode} {row.sectionName}</Text> },
    {
      key: 'active', label: 'Công việc (không tính Đã hủy)', width: 260,
      sortValue: (row) => row.totalActiveCount,
      render: (row) => canOpenTaskList && row.totalActiveCount > 0
        ? <Pressable accessibilityRole="button" onPress={() => openTasks(
          { sectionId: row.sectionId, areaId: row.areaId },
          'Công việc theo khu vực',
          `Hạng mục ${selectedSection ? `${selectedSection.code} ${selectedSection.name}` : 'Tất cả'}, Khu vực ${row.areaCode} ${row.areaName}`,
        )}><Text style={styles.linkText}>{fmtNumber(row.totalActiveCount)}</Text></Pressable>
        : <Text style={styles.tableValue}>{fmtNumber(row.totalActiveCount)}</Text>,
    },
    {
      key: 'completed', label: 'Hoàn tất', width: 120,
      sortValue: (row) => row.completedCount,
      render: (row) => canOpenTaskList && row.completedCount > 0
        ? <Pressable accessibilityRole="button" onPress={() => openTasks(
          { sectionId: row.sectionId, areaId: row.areaId, ...(completedStatus ? { status: completedStatus } : {}) },
          'Tỷ lệ Hoàn tất theo khu vực',
          `Hạng mục ${selectedSection ? `${selectedSection.code} ${selectedSection.name}` : 'Tất cả'}, Khu vực ${row.areaCode} ${row.areaName}`,
        )}><Text style={styles.linkText}>{fmtNumber(row.completedCount)}</Text></Pressable>
        : <Text style={styles.tableValue}>{fmtNumber(row.completedCount)}</Text>,
    },
    {
      key: 'rate', label: 'Tỷ lệ Hoàn tất', width: 170,
      sortValue: (row) => row.completionRate,
      render: (row) => <Text style={styles.tableText}>{row.completionRate === null ? 'Chưa có' : `${fmtNumber(row.completionRate)}%`}</Text>,
    },
    {
      key: 'issues', label: 'Vướng mắc chưa đóng', width: 190,
      sortValue: (row) => row.openIssueCount,
      render: (row) => canOpenIssueList && row.openIssueCount > 0
        ? <Pressable accessibilityRole="button" onPress={() => openIssues(row.openIssueIds)}><Text style={styles.linkText}>{fmtNumber(row.openIssueCount)}</Text></Pressable>
        : <Text style={styles.tableValue}>{fmtNumber(row.openIssueCount)}</Text>,
    },
  ];

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={[styles.heading, compact && styles.headingCompact]}>
        <View style={styles.headingCopy}>
            <Text style={styles.title}>Tổng quan dự án</Text>
            <Text style={styles.updatedAt}>{data ? `Số liệu tính lúc ${fmtDateTime(data.generatedAt)}` : 'Đang cập nhật số liệu…'}</Text>
        </View>
            <Pressable accessibilityRole="button" onPress={() => setExportOpen(true)} style={styles.exportButton}>
            <Text style={styles.exportText}>Xuất Excel</Text>
          </Pressable>
      </View>

      <View style={styles.projectMeta}>
          <Text style={styles.metaText}>{project?.code ? `${project.code} ` : ''}{projectName} · {projectDate}</Text>
          <View style={styles.projectStatus}><Text style={styles.projectStatusText}>{statusLabel.replace(/^Dự án:\s*/, '')}</Text></View>
      </View>

      <View style={[styles.filterRow, compact && styles.filterRowCompact]}>
        <SelectField label="Hạng mục" value={sectionId} options={sectionOptions} allOptionValue="" onChange={(value) => { setSectionId(value); setAreaId(''); }} style={styles.filter} />
        <SelectField label="Khu vực" value={areaId} options={areaOptions} allOptionValue="" onChange={setAreaId} style={styles.filter} />
      </View>

      {error ? <Text accessibilityRole="alert" style={styles.error}>{error instanceof Error ? error.message : 'Không tải được tổng quan dự án.'}</Text> : null}
      {overviewQuery.isLoading && !data ? <View style={styles.loading}><ActivityIndicator color={color.primary} /><Text style={styles.tableText}>Đang tính số liệu dự án…</Text></View> : null}

      {data ? <>
        <View style={styles.metricGrid}>
          <MetricCard label="Công việc" value={fmtNumber(data.totalTaskCount)} note={`Đã hủy: ${fmtNumber(data.cancelledTaskCount)}, hiện riêng`} onPress={canOpenTaskList ? () => openTasks({}, 'Tổng số Công việc') : undefined} />
          <MetricCard label="Tỷ lệ Hoàn tất" value={activeCount > 0 ? `${fmtNumber((completedCount * 100) / activeCount)}%` : 'Chưa có'} note={`${fmtNumber(completedCount)}/${fmtNumber(activeCount)}, không tính Đã hủy`} onPress={canOpenTaskList && completedStatus ? () => openTasks({ status: completedStatus }, 'Tỷ lệ Hoàn tất') : undefined} />
          <MetricCard label="Công việc quá hạn" value={fmtNumber(data.overdueCount)} note="Theo hạn hiệu lực" tone="warning" onPress={canOpenTaskList ? () => openTasks({ warning: 'OVERDUE' }, 'Công việc quá hạn') : undefined} />
          <MetricCard label="Vướng mắc đang mở" value={fmtNumber(Object.values(data.openIssuesByLevel).reduce((sum, count) => sum + count, 0))} note={`Quá hạn: ${fmtNumber(data.overdueIssues)}`} onPress={canOpenIssueList && Object.values(data.openIssuesByLevel).some((count) => count > 0) ? () => openIssues(ISSUE_LEVELS.flatMap((level) => data.openIssueIdsByLevel[level] ?? [])) : undefined} />
          <MetricCard label="Hàng chờ QC" value={fmtNumber(data.queueCount)} note={`Chờ lâu nhất: ${data.longestWaitHours === null ? 'Chưa có' : `${fmtNumber(data.longestWaitHours)} giờ`}`} onPress={projectMember?.roles.includes('QC') || data.queueTaskIds.length > 0 ? openQueue : undefined} />
          <MetricCard label="Đạt ở lần kiểm đầu" value={data.firstPassRateThisWeek.rate === null ? 'Chưa có' : `${fmtNumber(data.firstPassRateThisWeek.rate)}%`} note={`Tuần ${fmtDate(data.firstPassRateThisWeek.weekStart)} – ${fmtDate(data.firstPassRateThisWeek.weekEnd)}`} onPress={canOpenTaskList && data.firstPassRateThisWeek.taskIds.length > 0 ? () => openTasks({ ids: data.firstPassRateThisWeek.taskIds.join(',') }, 'Đạt ở lần kiểm đầu') : undefined} />
        </View>

        <View style={[styles.tableRow, compact && styles.tableRowCompact]}>
          <View style={styles.panel}>
            <SectionHeading title="Công việc theo trạng thái" />
              <DataTable columns={statusColumns} rows={statusRows} tableWidth={420} getRowKey={(row) => row.status}
            />
          </View>
          <View style={styles.panel}>
            <SectionHeading title="Vướng mắc đang mở theo cấp" />
              <DataTable columns={issueColumns} rows={issueLevelRows} tableWidth={390} getRowKey={(row) => row.level} />
          </View>
        </View>

        <View style={styles.panel}>
          <SectionHeading title="Tỷ lệ Hoàn tất theo khu vực" />
          <DataTable columns={areaColumns} rows={data.completionByArea} tableWidth={1150} getRowKey={(row) => row.areaId} emptyLabel="Chưa có khu vực trong phạm vi lọc." />
          <Text style={styles.footnote}>Tỷ lệ Hoàn tất = số Công việc Hoàn tất ÷ số Công việc không tính Đã hủy; chưa có Công việc thì hiện Chưa có. {isCoordinator ? 'Điều phối viên mặc định xem khu vực được phân công. ' : ''}Bấm vào một số để mở danh sách Công việc tạo nên số đó.</Text>
        </View>
      </> : null}
        <ExcelExportDialog
          visible={exportOpen}
          reportTitle="Bảng tổng quan"
          filterSummary={`Hạng mục: ${sectionOptions.find((option) => option.value === sectionId)?.label ?? 'Tất cả'}; Khu vực: ${areaOptions.find((option) => option.value === areaId)?.label ?? 'Tất cả'}${isCoordinator ? '; Phạm vi khu vực phụ trách' : ''}`}
          onCancel={() => setExportOpen(false)}
          onExport={() => downloadExcelExport({
            projectId,
            report: 'overview',
            ...(sectionId ? { sectionId: Number(sectionId) } : {}),
            ...(areaId ? { areaId: Number(areaId) } : {}),
            ...(isCoordinator ? { myAreasOnly: true } : {}),
          })}
        />
      </ScrollView>
  );
}

function MetricCard({ label, value, note, tone, onPress }: { label: string; value: string; note: string; tone?: 'warning'; onPress?: () => void }) {
  return (
    <Pressable accessibilityRole={onPress ? 'button' : undefined} disabled={!onPress} onPress={onPress} style={[styles.metricCard, tone === 'warning' && styles.metricWarning]}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={[styles.metricValue, tone === 'warning' && styles.alertText]}>{value}</Text>
      <View style={styles.metricFooter}>
        <Text numberOfLines={2} style={styles.metricNote}>{note}</Text>
          {onPress ? <Text style={styles.metricLink}>Xem danh sách ›</Text> : null}
      </View>
    </Pressable>
  );
}

function SectionHeading({ title, detail }: { title: string; detail?: string }) {
  return <View style={styles.sectionHeading}><Text style={styles.sectionTitle}>{title}</Text>{detail ? <Text style={styles.sectionDetail}>{detail}</Text> : null}</View>;
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, gap: 16, paddingBottom: 24, backgroundColor: '#FFFFFF' },
  heading: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 20 },
  headingCompact: { alignItems: 'flex-start', flexDirection: 'column' },
  headingCopy: { gap: 2 },
  title: { color: '#1A1A1A', fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '600' },
  updatedAt: { color: '#5C5C5C', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  exportButton: { minHeight: 36, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14, borderWidth: 1, borderColor: '#D4D4D4', borderRadius: 8, backgroundColor: '#FFFFFF' },
  exportText: { color: '#1A1A1A', fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  projectMeta: { minHeight: 36, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 12 },
  metaText: { color: '#5C5C5C', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  projectStatus: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 16, backgroundColor: '#DBEAFE' },
  projectStatusText: { color: '#1D4ED8', fontFamily: font.family, fontSize: 12, lineHeight: 18, fontWeight: '600' },
  filterRow: { flexDirection: 'row', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 },
  filterRowCompact: { alignItems: 'stretch', flexDirection: 'column' },
  filter: { width: 200, minWidth: 160, minHeight: 36, height: 36 },
  metricGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
    metricCard: { flexGrow: 1, flexBasis: 170, minWidth: 160, minHeight: 160, justifyContent: 'space-between', gap: 12, padding: 16, borderWidth: 1, borderColor: '#D4D4D4', borderRadius: 8, backgroundColor: '#FFFFFF' },
  metricWarning: { borderColor: '#D4D4D4', backgroundColor: '#FFFFFF' },
  metricLabel: { color: '#5C5C5C', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  metricValue: { color: '#1D4ED8', fontFamily: font.family, fontSize: 28, lineHeight: 34, fontWeight: '700' },
    metricFooter: { minHeight: 32, flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'flex-end', gap: 4 },
    metricNote: { color: '#5C5C5C', fontFamily: font.family, fontSize: 11, lineHeight: 14 },
  metricLink: { color: '#1D4ED8', fontFamily: font.family, fontSize: 12, lineHeight: 18, fontWeight: '600' },
  tableRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'flex-start', gap: 24 },
  tableRowCompact: { flexDirection: 'column' },
  panel: { minWidth: 0, gap: 10, backgroundColor: '#FFFFFF' },
  sectionHeading: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
  sectionTitle: { color: '#1A1A1A', fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  sectionDetail: { color: '#5C5C5C', fontFamily: font.family, fontSize: 12, lineHeight: 18 },
  tableText: { color: '#1A1A1A', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  tableValue: { color: '#1A1A1A', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  linkText: { color: '#1D4ED8', fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  footnote: { color: '#5C5C5C', fontFamily: font.family, fontSize: 12, lineHeight: 18 },
  alertText: { color: '#B45309' },
  alertLink: { color: '#B45309', fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  loading: { minHeight: 120, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 },
  error: { color: '#991B1B', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  state: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
});
