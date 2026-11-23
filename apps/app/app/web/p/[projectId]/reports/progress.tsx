// MH-W22 Báo cáo tiến độ (Web)
import { useMemo, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { SCREENS, TASK_STATUSES, TASK_STATUS_LABEL, type TaskStatus } from '@vinacon/shared';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { z } from 'zod';
import { downloadExcelExport } from '../../../../../src/api/client';
import { useQ } from '../../../../../src/api/hooks';
import { fmtDate, fmtNumber } from '../../../../../src/format';
import { useSession } from '../../../../../src/session';
import { DataTable, type DataColumn } from '../../../../../src/ui/DataTable';
import { ExcelExportDialog } from '../../../../../src/ui/ExcelExportDialog';
import { SelectField, type SelectOption } from '../../../../../src/ui/SelectField';
import { TaskStatusChip } from '../../../../../src/ui/TaskStatusChip';
import { color, font } from '../../../../../src/ui/theme';

export const SCREEN = SCREENS.find((screen) => screen.code === 'MH-W22')!;

const structureSchema = z.object({
  sections: z.array(z.object({
    isActive: z.boolean(),
    areas: z.array(z.object({ id: z.number(), code: z.string(), name: z.string(), isActive: z.boolean() })),
  })),
});
const crewsSchema = z.array(z.object({ crewId: z.number(), code: z.string(), name: z.string(), leftOn: z.string().nullable() }));
const workTypesSchema = z.array(z.object({ id: z.number(), code: z.string(), name: z.string(), isActive: z.boolean() }));

const activeTaskSchema = z.object({
  taskId: z.number(), code: z.string(), name: z.string(), status: z.enum(TASK_STATUSES),
  areaCode: z.string(), areaName: z.string(), crewCode: z.string().nullable(), crewName: z.string().nullable(),
  workTypeName: z.string(), progressStep: z.enum(['P25', 'P50', 'P75', 'NEAR_DONE']).nullable(),
  progressSummary: z.string(), cumulativeQuantity: z.number(), plannedQuantity: z.number().nullable(), unit: z.string().nullable(),
  dailyLogSummary: z.string(), issueSummary: z.string(), statusChangeCount: z.number(), progressUpdateCount: z.number(),
  dailyLogCount: z.number(), issueCount: z.number(), inspectionCount: z.number(),
});
const dayReportSchema = z.object({
  period: z.literal('DAY'), date: z.string(),
  summary: z.object({ activeTaskCount: z.number(), progressUpdateCount: z.number(), dailyLogCount: z.number(), issueCount: z.number(), inspectionCount: z.number() }),
  activeTasks: z.array(activeTaskSchema), activeTaskIds: z.array(z.number()),
  progressUpdates: z.array(z.object({ id: z.number(), taskId: z.number(), step: z.enum(['P25', 'P50', 'P75', 'NEAR_DONE']), quantityToday: z.number().nullable() })),
  dailyLogs: z.array(z.object({ id: z.number(), taskId: z.number(), content: z.string() })),
  issuesCreated: z.array(z.object({ id: z.number(), taskId: z.number(), content: z.string() })),
  inspectionsRecorded: z.array(z.object({ id: z.number(), taskId: z.number(), taskCode: z.string(), pointName: z.string(), conclusion: z.string() })),
});
const ppcWeekSchema = z.object({
  weekStart: z.string(), weekEnd: z.string(), planned: z.number(), doneOnTime: z.number(), missed: z.number(), ppcPercent: z.number().nullable(),
  plannedTaskIds: z.array(z.number()), doneOnTimeTaskIds: z.array(z.number()), missedTaskIds: z.array(z.number()),
  filter: z.object({
    planned: z.object({ ids: z.string() }), doneOnTime: z.object({ ids: z.string() }), missed: z.object({ ids: z.string() }),
  }),
});
const dueTaskSchema = z.object({
  taskId: z.number(), code: z.string(), name: z.string(), crewCode: z.string().nullable(), crewName: z.string().nullable(),
  weekStart: z.string(), effectiveDueDate: z.string(), doneOn: z.string().nullable(),
  result: z.enum(['PENDING', 'ON_TIME', 'LATE']), status: z.enum(TASK_STATUSES).nullable(), statusLabel: z.string(),
});
const periodReportSchema = z.object({
  period: z.enum(['WEEK', 'MONTH']), from: z.string(), to: z.string(),
  tasksByStatus: z.record(z.enum(TASK_STATUSES), z.number()),
  statusTaskIds: z.record(z.enum(TASK_STATUSES), z.array(z.number())),
  weeklyPpc: z.array(ppcWeekSchema), ppcSummary: z.object({ planned: z.number(), doneOnTime: z.number(), ppcPercent: z.number().nullable() }),
  doneOnTimeCount: z.number(), doneOnTimeTaskIds: z.array(z.number()), doneLateCount: z.number(), doneLateTaskIds: z.array(z.number()),
  overdueAtEndCount: z.number(), overdueAtEndTaskIds: z.array(z.number()), dueTaskCount: z.number(), dueTaskIds: z.array(z.number()),
  dueTasks: z.array(dueTaskSchema),
});
const reportSchema = z.union([dayReportSchema, periodReportSchema]);
type DayReport = z.infer<typeof dayReportSchema>;
type PeriodReport = z.infer<typeof periodReportSchema>;
type StatusRow = { status: TaskStatus; count: number; taskIds: number[] };
type PpcRow = PeriodReport['weeklyPpc'][number];
type DueTask = PeriodReport['dueTasks'][number];
type ActiveTask = DayReport['activeTasks'][number];

const periodOptions: SelectOption[] = [
  { value: 'DAY', label: 'Ngày' },
  { value: 'WEEK', label: 'Tuần' },
  { value: 'MONTH', label: 'Tháng' },
];

export default function WebProgressReportScreen() {
  const { projectId: rawProjectId } = useLocalSearchParams<{ projectId: string }>();
  const projectId = Number(rawProjectId);
  const validProjectId = Number.isSafeInteger(projectId) && projectId > 0;
  const { width } = useWindowDimensions();
  const compact = width < 1120;
  const { me } = useSession();
  const projectMember = me?.projects.find((project) => project.id === projectId);
  const canView = Boolean(projectMember?.roles.some((role) => role === 'PROJECT_MANAGER' || role === 'COORDINATOR')) && me?.channel === 'WEB';
  const isCoordinator = Boolean(projectMember?.roles.includes('COORDINATOR'));
  const allowedAreaIds = new Set(projectMember?.areaIds ?? []);

  const initialRange = useMemo(() => currentVietnamWeek(), []);
  const [period, setPeriod] = useState<'DAY' | 'WEEK' | 'MONTH'>('WEEK');
  const [dayDate, setDayDate] = useState(initialRange.today);
  const [fromDate, setFromDate] = useState(initialRange.from);
  const [toDate, setToDate] = useState(initialRange.to);
  const [dayText, setDayText] = useState(fmtDate(initialRange.today));
  const [fromText, setFromText] = useState(fmtDate(initialRange.from));
  const [toText, setToText] = useState(fmtDate(initialRange.to));
  const [areaId, setAreaId] = useState('');
  const [crewId, setCrewId] = useState('');
  const [workTypeId, setWorkTypeId] = useState('');
    const [exportOpen, setExportOpen] = useState(false);

  const queryFrom = period === 'DAY' ? dayDate : fromDate;
  const queryTo = period === 'DAY' ? dayDate : toDate;
  const params = useMemo(() => ({
    projectId,
    period,
    from: queryFrom,
    to: queryTo,
    ...(areaId ? { areaId: Number(areaId) } : {}),
    ...(crewId ? { crewId: Number(crewId) } : {}),
    ...(workTypeId ? { workTypeId: Number(workTypeId) } : {}),
  }), [projectId, period, queryFrom, queryTo, areaId, crewId, workTypeId]);
  const reportQuery = useQ('REPORT_PROGRESS', params, { enabled: validProjectId && canView });
  const structureQuery = useQ('PROJECT_STRUCTURE', { projectId }, { enabled: validProjectId && canView });
  const crewsQuery = useQ('PROJECT_CREWS', { projectId, includeLeft: true }, { enabled: validProjectId && canView });
  const workTypesQuery = useQ('WORK_TYPES', { projectId }, { enabled: validProjectId && canView });

  const parsedReport = reportSchema.safeParse(reportQuery.data);
  const report = parsedReport.success ? parsedReport.data : null;
  const structure = structureSchema.safeParse(structureQuery.data);
  const sections = structure.success ? structure.data.sections.filter((section) => section.isActive) : [];
  const areas = sections.flatMap((section) => section.areas)
    .filter((area) => area.isActive && (!isCoordinator || allowedAreaIds.has(area.id)));
  const areaOptions: SelectOption[] = [
    { value: '', label: 'Tất cả' },
    ...areas.map((area) => ({ value: String(area.id), label: `${area.code} · ${area.name}` })),
  ];
  const crewsResult = crewsSchema.safeParse(crewsQuery.data);
  const crews = crewsResult.success ? crewsResult.data : [];
  const crewOptions: SelectOption[] = [
    { value: '', label: 'Tất cả' },
    ...crews.map((crew) => ({ value: String(crew.crewId), label: `${crew.code} · ${crew.name}${crew.leftOn ? ' · Đã rời dự án' : ''}` })),
  ];
  const workTypesResult = workTypesSchema.safeParse(workTypesQuery.data);
  const workTypes = workTypesResult.success ? workTypesResult.data : [];
  const workTypeOptions: SelectOption[] = [
    { value: '', label: 'Tất cả' },
    ...workTypes.map((workType) => ({ value: String(workType.id), label: `${workType.code} · ${workType.name}` })),
  ];
  const error = reportQuery.error ?? structureQuery.error ?? crewsQuery.error ?? workTypesQuery.error;

  function openTasks(ids: number[], extra: Record<string, string | number> = {}) {
    if (ids.length === 0) return;
    const selectedArea = areaOptions.find((option) => option.value === areaId)?.label ?? 'Tất cả';
    const selectedCrew = crewOptions.find((option) => option.value === crewId)?.label ?? 'Tất cả';
    const selectedWorkType = workTypeOptions.find((option) => option.value === workTypeId)?.label ?? 'Tất cả';
    const periodFilter = period === 'DAY'
      ? `Ngày ${fmtDate(dayDate)}`
      : `${period === 'WEEK' ? 'Tuần' : 'Tháng'} ${fmtDate(queryFrom)} – ${fmtDate(queryTo)}`;
    const query = new URLSearchParams({
      ids: ids.join(','),
      traceFromScreen: 'MH-W22',
      traceTitle: 'Danh sách Công việc',
      traceMetric: 'Báo cáo tiến độ',
      traceFilters: `Kỳ ${periodFilter}, Khu vực ${selectedArea}, Tổ ${selectedCrew}, Loại công việc ${selectedWorkType}`,
      ...Object.fromEntries(Object.entries(extra).map(([key, value]) => [key, String(value)])),
    });
    router.push(`/web/p/${projectId}/trace?${query.toString()}` as never);
  }

  function openIssues(ids: number[]) {
    if (ids.length === 0) return;
    router.push(`/web/p/${projectId}/issues?ids=${ids.join(',')}` as never);
  }

  function openTask(taskId: number) {
    router.push(`/web/p/${projectId}/tasks/${taskId}` as never);
  }

  function changePeriod(value: string) {
    const nextPeriod = value as 'DAY' | 'WEEK' | 'MONTH';
    setPeriod(nextPeriod);
    if (nextPeriod === 'MONTH') {
      const monthRange = currentVietnamMonth();
      setFromDate(monthRange.from);
      setToDate(monthRange.to);
      setFromText(fmtDate(monthRange.from));
      setToText(fmtDate(monthRange.to));
    } else if (nextPeriod === 'WEEK') {
      const week = currentVietnamWeek();
      setFromDate(week.from);
      setToDate(week.to);
      setFromText(fmtDate(week.from));
      setToText(fmtDate(week.to));
    }
  }

  if (!validProjectId) return <Text style={styles.state}>Không tìm thấy dự án.</Text>;
  if (!canView) return <Text style={styles.state}>Bạn không có quyền xem báo cáo tiến độ trên Web.</Text>;

  const statusRows: StatusRow[] = report && report.period !== 'DAY'
    ? TASK_STATUSES.map((status) => ({ status, count: report.tasksByStatus[status] ?? 0, taskIds: report.statusTaskIds[status] ?? [] })).filter((row) => row.count > 0)
    : [];
  const statusColumns: DataColumn<StatusRow>[] = [
    { key: 'status', label: 'Trạng thái cuối kỳ', width: 300, sortValue: (row) => TASK_STATUS_LABEL[row.status], render: (row) => <TaskStatusChip status={row.status} /> },
    { key: 'count', label: 'Số Công việc', width: 140, sortValue: (row) => row.count, render: (row) => <LinkedCount count={row.count} onPress={() => openTasks(row.taskIds)} /> },
  ];
  const ppcColumns: DataColumn<PpcRow>[] = [
    { key: 'week', label: 'Tuần', width: 200, sortValue: (row) => row.weekStart, render: (row) => <Text style={styles.tableText}>{fmtDate(row.weekStart)} – {fmtDate(row.weekEnd)}</Text> },
    { key: 'planned', label: 'Có hạn trong tuần', width: 170, sortValue: (row) => row.planned, render: (row) => <LinkedCount count={row.planned} onPress={() => openTasks(row.plannedTaskIds)} /> },
    { key: 'onTime', label: 'Thi công xong đúng hạn', width: 190, sortValue: (row) => row.doneOnTime, render: (row) => <LinkedCount count={row.doneOnTime} onPress={() => openTasks(row.doneOnTimeTaskIds)} /> },
    { key: 'ppc', label: 'PPC', width: 120, sortValue: (row) => row.ppcPercent, render: (row) => <Text style={styles.tableText}>{formatPercent(row.ppcPercent)}</Text> },
  ];
  const dueColumns: DataColumn<DueTask>[] = [
    { key: 'task', label: 'Công việc', width: 260, sortValue: (row) => row.code, render: (row) => <TaskCell code={row.code} name={row.name} /> },
    { key: 'crew', label: 'Tổ', width: 150, sortValue: (row) => row.crewCode, render: (row) => <Text style={styles.tableText}>{row.crewCode ? `${row.crewCode} · ${row.crewName ?? ''}` : 'Chưa có'}</Text> },
    { key: 'due', label: 'Hạn hiệu lực', width: 140, sortValue: (row) => row.effectiveDueDate, render: (row) => <Text style={styles.tableText}>{fmtDate(row.effectiveDueDate)}</Text> },
    { key: 'done', label: 'Báo Thi công xong', width: 170, sortValue: (row) => row.doneOn, render: (row) => <Text style={styles.tableText}>{row.doneOn ? fmtDate(row.doneOn) : 'Chưa có'}</Text> },
    { key: 'result', label: 'Kết quả', width: 140, sortValue: (row) => row.result, render: (row) => <ResultChip result={row.result} /> },
    { key: 'status', label: 'Trạng thái cuối kỳ', width: 220, sortValue: (row) => row.status ? TASK_STATUS_LABEL[row.status] : row.statusLabel, render: (row) => row.status ? <TaskStatusChip status={row.status} /> : <Text style={styles.tableText}>{row.statusLabel}</Text> },
  ];
  const dayColumns: DataColumn<ActiveTask>[] = [
    { key: 'task', label: 'Công việc', width: 230, sortValue: (row) => row.code, render: (row) => <TaskCell code={row.code} name={row.name} /> },
    { key: 'crew', label: 'Tổ', width: 140, sortValue: (row) => row.crewCode, render: (row) => <Text style={styles.tableText}>{row.crewCode ? `${row.crewCode} · ${row.crewName ?? ''}` : 'Chưa có'}</Text> },
    { key: 'status', label: 'Trạng thái', width: 200, sortValue: (row) => TASK_STATUS_LABEL[row.status], render: (row) => <TaskStatusChip status={row.status} /> },
    { key: 'progress', label: 'Tiến độ', width: 170, sortValue: (row) => formatTaskProgress(row), render: (row) => <Text style={styles.tableText}>{formatTaskProgress(row)}</Text> },
    { key: 'log', label: 'Nhật ký', width: 220, sortValue: (row) => row.dailyLogSummary, render: (row) => <Text numberOfLines={2} style={styles.tableText}>{row.dailyLogSummary}</Text> },
    { key: 'issues', label: 'Vướng mắc phát sinh', width: 192, sortValue: (row) => row.issueSummary, render: (row) => <Text numberOfLines={2} style={styles.tableText}>{row.issueSummary}</Text> },
  ];

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={[styles.heading, compact && styles.headingCompact]}>
        <Text style={styles.title}>Báo cáo</Text>
          <Pressable accessibilityRole="button" onPress={() => setExportOpen(true)} style={styles.exportButton}>
          <Text style={styles.exportText}>Xuất Excel</Text>
        </Pressable>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator style={styles.tabs} contentContainerStyle={styles.tabList}>
        <ReportTab label="Báo cáo tiến độ" active />
          <ReportTab label="Báo cáo chất lượng" onPress={() => router.push(`/web/p/${projectId}/reports/quality` as never)} />
            <ReportTab label="Báo cáo vướng mắc" onPress={() => router.push(`/web/p/${projectId}/reports/issues` as never)} />
      </ScrollView>

      <View style={[styles.filterRow, compact && styles.filterRowCompact]}>
        <View style={styles.filterField}>
            <SelectField label="Kỳ" value={period} options={periodOptions} onChange={changePeriod} style={styles.selectInput} />
        </View>
        {period === 'DAY' ? (
          <DateField label="Ngày" value={dayText} onChange={(value) => {
            setDayText(value);
            const parsed = parseVietnameseDate(value);
            if (parsed) setDayDate(parsed);
          }} />
        ) : <>
          <DateField label="Từ ngày" value={fromText} onChange={(value) => {
            setFromText(value);
            const parsed = parseVietnameseDate(value);
            if (parsed) setFromDate(parsed);
          }} />
          <DateField label="Đến ngày" value={toText} onChange={(value) => {
            setToText(value);
            const parsed = parseVietnameseDate(value);
            if (parsed) setToDate(parsed);
          }} />
        </>}
        <View style={styles.filterField}>
          <SelectField label="Khu vực" value={areaId} options={areaOptions} allOptionValue="" onChange={setAreaId} style={styles.selectInput} />
        </View>
        <View style={styles.filterField}>
          <SelectField label="Tổ" value={crewId} options={crewOptions} allOptionValue="" onChange={setCrewId} style={styles.selectInput} />
        </View>
        <View style={styles.filterField}>
          <SelectField label="Loại công việc" value={workTypeId} options={workTypeOptions} allOptionValue="" onChange={setWorkTypeId} style={styles.selectInput} />
        </View>
      </View>

      {error ? <Text accessibilityRole="alert" style={styles.error}>{error instanceof Error ? error.message : 'Không tải được báo cáo tiến độ.'}</Text> : null}
      {reportQuery.isLoading && !report ? <View style={styles.loading}><ActivityIndicator color={color.primary} /><Text style={styles.tableText}>Đang tổng hợp báo cáo tiến độ…</Text></View> : null}
      {!reportQuery.isLoading && !report && !error ? <Text style={styles.error}>Dữ liệu báo cáo không đúng định dạng.</Text> : null}

      {report?.period === 'DAY' ? (
        <>
          <View style={styles.metricGrid}>
            <MetricCard label="Công việc có hoạt động" value={fmtNumber(report.summary.activeTaskCount)} onPress={() => openTasks(report.activeTaskIds)} />
            <MetricCard label="Cập nhật tiến độ" value={fmtNumber(report.summary.progressUpdateCount)} onPress={() => openTasks(uniqueTaskIds(report.progressUpdates))} />
            <MetricCard label="Dòng nhật ký" value={fmtNumber(report.summary.dailyLogCount)} onPress={() => openTasks(uniqueTaskIds(report.dailyLogs))} />
            <MetricCard label="Vướng mắc phát sinh" value={fmtNumber(report.summary.issueCount)} onPress={() => openIssues(report.issuesCreated.map((row) => row.id))} />
            <MetricCard label="Lần kiểm" value={fmtNumber(report.summary.inspectionCount)} onPress={() => openTasks(uniqueTaskIds(report.inspectionsRecorded))} />
          </View>
          <View style={styles.panel}>
            <SectionHeading title="Công việc có hoạt động trong ngày" />
            <DataTable columns={dayColumns} rows={report.activeTasks} tableWidth={1152} getRowKey={(row) => row.taskId} onRowPress={(row) => openTask(row.taskId)} emptyLabel="Chưa có Công việc hoạt động trong ngày." />
            <Text style={styles.inspectionLine}>
              Lần kiểm trong ngày: {report.inspectionsRecorded.length === 0 ? 'Chưa có.' : `${fmtNumber(report.inspectionsRecorded.length)} lần kiểm · ${report.inspectionsRecorded.map((row) => `${row.taskCode} · ${row.pointName}`).join('; ')}`}
            </Text>
            <Text style={styles.footnote}>Báo cáo ngày lấy từ dữ liệu đã ghi trong ngày: tiến độ, nhật ký, vướng mắc phát sinh, lần kiểm; dùng làm nguồn lập nhật ký và báo cáo ngày.</Text>
          </View>
        </>
      ) : null}

      {report && report.period !== 'DAY' ? (
        <>
          <View style={styles.metricGrid}>
            <MetricCard label={period === 'WEEK' ? 'Công việc có hạn trong tuần' : 'Công việc có hạn trong kỳ'} value={fmtNumber(report.ppcSummary.planned)} onPress={() => openTasks(report.dueTaskIds)} />
            <MetricCard label="Thi công xong đúng hạn" value={fmtNumber(report.doneOnTimeCount)} onPress={() => openTasks(report.doneOnTimeTaskIds)} />
            <MetricCard label="Thi công xong trễ hạn" value={fmtNumber(report.doneLateCount)} onPress={() => openTasks(report.doneLateTaskIds)} />
            <MetricCard label={period === 'WEEK' ? 'PPC tuần' : 'PPC trung bình kỳ'} value={formatPercent(report.ppcSummary.ppcPercent)} />
            <MetricCard label="Quá hạn cuối kỳ" value={fmtNumber(report.overdueAtEndCount)} onPress={() => openTasks(report.overdueAtEndTaskIds)} />
          </View>
          <View style={[styles.tableRow, compact && styles.tableRowCompact]}>
            <View style={styles.panel}>
              <SectionHeading title="Công việc theo trạng thái cuối kỳ" />
              <DataTable columns={statusColumns} rows={statusRows} tableWidth={440} getRowKey={(row) => row.status} emptyLabel="Chưa có Công việc trong kỳ." />
            </View>
            <View style={styles.panel}>
              <SectionHeading title="PPC từng tuần" />
              <DataTable columns={ppcColumns} rows={report.weeklyPpc} tableWidth={680} getRowKey={(row) => row.weekStart} emptyLabel="Chưa có tuần trong khoảng thời gian." />
            </View>
          </View>
          <View style={styles.panel}>
            <SectionHeading title="Công việc có hạn trong kỳ" />
            <DataTable columns={dueColumns} rows={report.dueTasks} tableWidth={1080} getRowKey={(row, index) => `${row.taskId}-${row.weekStart}-${index}`} onRowPress={(row) => openTask(row.taskId)} emptyLabel="Chưa có Công việc đến hạn trong kỳ." />
            <Text style={styles.footnote}>PPC = số Công việc có hạn trong tuần đạt Thi công xong đúng hạn ÷ tổng số Công việc có hạn trong tuần; hạn được xác định tại đầu tuần và cộng số ngày Tạm dừng trong tuần. Công việc Đã hủy không tính vào PPC.</Text>
          </View>
        </>
      ) : null}
        <ExcelExportDialog
          visible={exportOpen}
          reportTitle="Báo cáo tiến độ"
          filterSummary={`${period === 'DAY' ? `Ngày ${fmtDate(dayDate)}` : `${period === 'WEEK' ? 'Tuần' : 'Tháng'} ${fmtDate(queryFrom)} – ${fmtDate(queryTo)}`}; Khu vực: ${areaOptions.find((option) => option.value === areaId)?.label ?? 'Tất cả'}; Tổ: ${crewOptions.find((option) => option.value === crewId)?.label ?? 'Tất cả'}; Loại công việc: ${workTypeOptions.find((option) => option.value === workTypeId)?.label ?? 'Tất cả'}`}
          onCancel={() => setExportOpen(false)}
          onExport={() => downloadExcelExport({ ...params, report: 'progress' })}
        />
      </ScrollView>
  );
}

function ReportTab({ label, active = false, disabled = false, onPress }: { label: string; active?: boolean; disabled?: boolean; onPress?(): void }) {
  return (
    <Pressable disabled={active || disabled} onPress={onPress} accessibilityRole="tab" accessibilityState={{ selected: active, disabled: active || disabled }} style={[styles.tab, active && styles.tabActive]}>
      <Text style={[styles.tabText, active && styles.tabTextActive]}>{label}</Text>
    </Pressable>
  );
}

function DateField({ label, value, onChange }: { label: string; value: string; onChange(value: string): void }) {
  return (
    <View style={styles.filterField}>
      <Text style={styles.filterLabel}>{label}</Text>
      <View style={styles.dateInput}>
        <TextInput accessibilityLabel={label} value={value} onChangeText={onChange} placeholder="dd/mm/yyyy" style={styles.dateText} />
          <Text accessibilityElementsHidden style={styles.calendarIcon}>▦</Text>
      </View>
    </View>
  );
}

function MetricCard({ label, value, onPress }: { label: string; value: string; onPress?: () => void }) {
  return (
    <Pressable accessibilityRole={onPress ? 'button' : undefined} disabled={!onPress} onPress={onPress} style={styles.metricCard}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue}>{value}</Text>
      <View style={styles.metricFooter}>{onPress ? <Text style={styles.metricLink}>Xem danh sách ›</Text> : null}</View>
    </Pressable>
  );
}

function LinkedCount({ count, onPress }: { count: number; onPress(): void }) {
  return count > 0
    ? <Pressable accessibilityRole="button" onPress={onPress}><Text style={styles.linkText}>{fmtNumber(count)}</Text></Pressable>
    : <Text style={styles.tableText}>{fmtNumber(count)}</Text>;
}

function TaskCell({ code, name }: { code: string; name: string }) {
  return <View style={styles.taskCell}><Text style={styles.taskCode}>{code}</Text><Text numberOfLines={2} style={styles.tableText}>{name}</Text></View>;
}

function SectionHeading({ title }: { title: string }) {
  return <Text style={styles.sectionTitle}>{title}</Text>;
}

function ResultChip({ result }: { result: DueTask['result'] }) {
  const label = result === 'ON_TIME' ? 'Đúng hạn' : result === 'LATE' ? 'Trễ hạn' : 'Chưa có';
  const tone = result === 'ON_TIME' ? styles.resultOk : result === 'LATE' ? styles.resultLate : styles.resultPending;
    return <View style={[styles.resultChip, tone]}><Text style={[styles.resultText, result === 'LATE' && styles.resultLateText]}>{label}</Text></View>;
}

function currentVietnamWeek(): { today: string; from: string; to: string } {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
  const date = new Date(`${today}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  const from = date.toISOString().slice(0, 10);
  date.setUTCDate(date.getUTCDate() + 6);
  return { today, from, to: date.toISOString().slice(0, 10) };
}

function currentVietnamMonth(): { from: string; to: string } {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
  const [year, month] = today.split('-').map(Number);
  const from = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01`;
  const to = new Date(Date.UTC(year!, month!, 0)).toISOString().slice(0, 10);
  return { from, to };
}

function parseVietnameseDate(value: string): string | null {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day) return null;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function formatPercent(value: number | null): string {
  return value === null ? 'Chưa có' : `${fmtNumber(value)}%`;
}

function formatTaskProgress(task: ActiveTask): string {
  return task.progressSummary;
}

function uniqueTaskIds(rows: Array<{ taskId: number }>): number[] {
  return [...new Set(rows.map((row) => row.taskId))];
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, gap: 16, paddingBottom: 24, backgroundColor: '#FFFFFF' },
  heading: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 20 },
  headingCompact: { alignItems: 'flex-start' },
  title: { color: '#1A1A1A', fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '600' },
  exportButton: { minWidth: 98, height: 36, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14, borderWidth: 1, borderColor: '#D4D4D4', borderRadius: 8, backgroundColor: '#FFFFFF' },
  exportText: { color: '#1A1A1A', fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  tabs: { minHeight: 40, flexGrow: 0, flexShrink: 0, borderBottomWidth: 1, borderColor: '#D4D4D4' },
  tabList: { minWidth: '100%', flexDirection: 'row', alignItems: 'stretch', gap: 24 },
  tab: { flexShrink: 0, justifyContent: 'center', paddingHorizontal: 2, borderBottomWidth: 2, borderColor: 'transparent' },
  tabActive: { borderColor: '#1D4ED8' },
  tabText: { color: '#5C5C5C', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  tabTextActive: { color: '#1D4ED8', fontWeight: '600' },
  filterRow: { flexDirection: 'row', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 },
  filterRowCompact: { alignItems: 'stretch', flexDirection: 'column' },
  filterField: { width: 200, minWidth: 160, gap: 6 },
  selectInput: { width: '100%', height: 36, minHeight: 36, borderRadius: 8, paddingHorizontal: 12 },
  filterLabel: { color: '#1A1A1A', fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  dateInput: { height: 36, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, borderWidth: 1, borderColor: '#D4D4D4', borderRadius: 8, backgroundColor: '#FFFFFF' },
  dateText: { flex: 1, minWidth: 0, height: 34, padding: 0, color: '#1A1A1A', fontFamily: font.family, fontSize: 14, lineHeight: 20, outlineStyle: 'none' } as never,
  calendarIcon: { color: '#5C5C5C', fontSize: 14, lineHeight: 20 },
  metricGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  metricCard: { flexGrow: 1, flexBasis: 190, minWidth: 170, minHeight: 118, justifyContent: 'space-between', gap: 4, padding: 16, borderWidth: 1, borderColor: '#D4D4D4', borderRadius: 8, backgroundColor: '#FFFFFF' },
  metricLabel: { minHeight: 40, color: '#5C5C5C', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  metricValue: { color: '#1D4ED8', fontFamily: font.family, fontSize: 32, lineHeight: 40, fontWeight: '600' },
  metricFooter: { minHeight: 16, justifyContent: 'flex-end' },
  metricLink: { color: '#1D4ED8', fontFamily: font.family, fontSize: 12, lineHeight: 16, fontWeight: '600' },
  tableRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 24 },
  tableRowCompact: { flexDirection: 'column' },
  panel: { minWidth: 0, gap: 10, backgroundColor: '#FFFFFF' },
  sectionTitle: { color: '#1A1A1A', fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  tableText: { color: '#1A1A1A', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  taskCell: { gap: 2 },
  taskCode: { color: '#1A1A1A', fontFamily: font.family, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  linkText: { color: '#1D4ED8', fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  resultChip: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 12 },
  resultOk: { backgroundColor: '#DCFCE7' },
  resultLate: { backgroundColor: '#FEE2E2' },
  resultPending: { backgroundColor: '#F3F4F6' },
  resultText: { color: '#166534', fontFamily: font.family, fontSize: 12, lineHeight: 18, fontWeight: '600' },
  resultLateText: { color: '#991B1B' },
  inspectionLine: { color: '#1A1A1A', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  footnote: { color: '#5C5C5C', fontFamily: font.family, fontSize: 12, lineHeight: 18 },
  loading: { minHeight: 120, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 },
  error: { color: '#991B1B', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  state: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
});
