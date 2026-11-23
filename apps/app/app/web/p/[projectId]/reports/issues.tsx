// MH-W24 Báo cáo vướng mắc (Web)
import { useMemo, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import {
  ISSUE_CATEGORIES,
  ISSUE_CATEGORY_LABEL,
  ISSUE_LEVELS,
  ISSUE_LEVEL_LABEL,
  ISSUE_STATUSES,
  ISSUE_STATUS_LABEL,
  SCREENS,
} from '@vinacon/shared';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { z } from 'zod';
import { downloadExcelExport } from '../../../../../src/api/client';
import { useQ } from '../../../../../src/api/hooks';
import { fmtDate, fmtDateTime, fmtNumber } from '../../../../../src/format';
import { useSession } from '../../../../../src/session';
import { DataTable, type DataColumn } from '../../../../../src/ui/DataTable';
import { ExcelExportDialog } from '../../../../../src/ui/ExcelExportDialog';
import { SelectField, type SelectOption } from '../../../../../src/ui/SelectField';
import { StatusChip } from '../../../../../src/ui/StatusChip';
import { color, font } from '../../../../../src/ui/theme';

export const SCREEN = SCREENS.find((screen) => screen.code === 'MH-W24')!;

const structureSchema = z.object({
  sections: z.array(z.object({
    isActive: z.boolean(),
    areas: z.array(z.object({ id: z.number(), code: z.string(), name: z.string(), isActive: z.boolean() })),
  })),
});
const crewsSchema = z.array(z.object({
  crewId: z.number(), code: z.string(), name: z.string(), leftOn: z.string().nullable(),
}));
const countSchema = z.record(z.string(), z.number());
const idListSchema = z.array(z.number());
const categoryRowSchema = z.object({
  category: z.string(), label: z.string(), count: z.number(), taskCount: z.number(), issueIds: idListSchema, taskIds: idListSchema,
});
const levelRowSchema = z.object({
  level: z.string(), label: z.string(), count: z.number(), escalationCount: z.number(), taskCount: z.number(), issueIds: idListSchema, taskIds: idListSchema,
});
const statusRowSchema = z.object({
  status: z.string(), label: z.string(), count: z.number(), taskCount: z.number(), issueIds: idListSchema, taskIds: idListSchema,
});
const issueDetailSchema = z.object({
  issueId: z.number(), category: z.string(), level: z.string(), status: z.string(), content: z.string(),
  isBlocking: z.boolean(), escalationCount: z.number(), recordedAt: z.string(),
});
const reportSchema = z.object({
  byCategory: countSchema,
  categoryRows: z.array(categoryRowSchema),
  byLevel: countSchema,
  levelRows: z.array(levelRowSchema),
  byStatus: countSchema,
  statusRows: z.array(statusRowSchema),
  resolveHours: z.object({ avg: z.number().nullable(), max: z.number().nullable(), closedCount: z.number(), issueIds: idListSchema, taskIds: idListSchema }),
  escalationSummary: z.object({ totalEscalations: z.number(), escalatedIssueCount: z.number(), escalatedIssueIds: idListSchema, escalatedTaskIds: idListSchema }),
  overdueOpen: z.array(z.object({
    issueId: z.number(), taskId: z.number(), taskCode: z.string(), taskName: z.string(), areaId: z.number(), areaCode: z.string(), areaName: z.string(),
    crewId: z.number().nullable(), crewCode: z.string().nullable(), crewName: z.string().nullable(), category: z.string(), level: z.string(),
    status: z.string(), content: z.string(), isBlocking: z.boolean(), escalationCount: z.number(), reporterName: z.string(), handlerName: z.string(),
    recordedAt: z.string(), handlerSince: z.string(), resolvedAt: z.string().nullable(), waitHours: z.number(), overdueHours: z.number(),
  })),
  byLateTask: z.array(z.object({
    taskId: z.number(), taskCode: z.string(), taskName: z.string(), status: z.string(), areaCode: z.string(), areaName: z.string(),
    crewId: z.number().nullable(), crewCode: z.string().nullable(), crewName: z.string().nullable(), effectiveDueDate: z.string().nullable(),
    doneOn: z.string().nullable(), isOverdue: z.boolean(), isDoneLate: z.boolean(), issueCount: z.number(), openIssueCount: z.number(),
    blockingIssueCount: z.number(), escalationCount: z.number(), categories: z.array(z.string()), issueIds: idListSchema, issues: z.array(issueDetailSchema),
  })),
});

type Report = z.infer<typeof reportSchema>;
type CategoryRow = Report['categoryRows'][number];
type LevelRow = Report['levelRows'][number];
type StatusRow = Report['statusRows'][number];
type OverdueRow = Report['overdueOpen'][number];
type LateTaskRow = Report['byLateTask'][number];

const categoryOptions: SelectOption[] = [
  { value: '', label: 'Tất cả' },
  ...ISSUE_CATEGORIES.map((category) => ({ value: category, label: ISSUE_CATEGORY_LABEL[category] })),
];
const levelOptions: SelectOption[] = [
  { value: '', label: 'Tất cả' },
  ...ISSUE_LEVELS.map((level) => ({ value: level, label: ISSUE_LEVEL_LABEL[level] })),
];
const statusOptions: SelectOption[] = [
  { value: '', label: 'Tất cả' },
  ...ISSUE_STATUSES.map((status) => ({ value: status, label: ISSUE_STATUS_LABEL[status] })),
];

export default function WebIssuesReportScreen() {
  const { projectId: rawProjectId } = useLocalSearchParams<{ projectId: string }>();
  const projectId = Number(rawProjectId);
  const validProjectId = Number.isSafeInteger(projectId) && projectId > 0;
  const { width } = useWindowDimensions();
  const compact = width < 1120;
  const { me } = useSession();
  const projectMember = me?.projects.find((project) => project.id === projectId);
  const roles = projectMember?.roles ?? [];
  const isCoordinator = roles.includes('COORDINATOR');
  const canView = Boolean(roles.some((role) => role === 'PROJECT_MANAGER' || role === 'COORDINATOR')) && me?.channel === 'WEB';
  const allowedAreaIds = new Set(projectMember?.areaIds ?? []);
  const initialPeriod = useMemo(() => currentVietnamMonth(), []);
  const [fromText, setFromText] = useState(fmtDate(initialPeriod.from));
  const [toText, setToText] = useState(fmtDate(initialPeriod.to));
  const [areaId, setAreaId] = useState('');
  const [crewId, setCrewId] = useState('');
  const [category, setCategory] = useState('');
  const [level, setLevel] = useState('');
  const [status, setStatus] = useState('');
    const [exportOpen, setExportOpen] = useState(false);
  const from = parseVietnameseDate(fromText);
  const to = parseVietnameseDate(toText);
  const dateRangeValid = Boolean(from && to && from <= to);
  const params = useMemo(() => ({
    projectId,
    from: from ?? initialPeriod.from,
    to: to ?? initialPeriod.to,
    ...(areaId ? { areaId: Number(areaId) } : {}),
    ...(crewId ? { crewId: Number(crewId) } : {}),
    ...(category ? { category: category as (typeof ISSUE_CATEGORIES)[number] } : {}),
    ...(level ? { level: level as (typeof ISSUE_LEVELS)[number] } : {}),
    ...(status ? { status: status as (typeof ISSUE_STATUSES)[number] } : {}),
  }), [projectId, from, to, areaId, crewId, category, level, status, initialPeriod.from, initialPeriod.to]);
  const reportQuery = useQ('REPORT_ISSUES', params, { enabled: validProjectId && canView && dateRangeValid });
  const structureQuery = useQ('PROJECT_STRUCTURE', { projectId }, { enabled: validProjectId && canView });
  const crewsQuery = useQ('PROJECT_CREWS', { projectId, includeLeft: true }, { enabled: validProjectId && canView });
  const reportResult = reportSchema.safeParse(reportQuery.data);
  const report = reportResult.success ? reportResult.data : null;
  const structureResult = structureSchema.safeParse(structureQuery.data);
  const areas = structureResult.success
    ? structureResult.data.sections.filter((section) => section.isActive).flatMap((section) => section.areas)
      .filter((area) => area.isActive && (!isCoordinator || allowedAreaIds.has(area.id)))
    : [];
  const crewResult = crewsSchema.safeParse(crewsQuery.data);
  const crews = crewResult.success ? crewResult.data : [];
  const areaOptions: SelectOption[] = [
    { value: '', label: 'Tất cả' },
    ...areas.map((area) => ({ value: String(area.id), label: `${area.code} · ${area.name}` })),
  ];
  const crewOptions: SelectOption[] = [
    { value: '', label: 'Tất cả' },
    ...crews.map((crew) => ({ value: String(crew.crewId), label: `${crew.code} · ${crew.name}${crew.leftOn ? ' · Đã rời dự án' : ''}` })),
  ];
  const error = reportQuery.error ?? structureQuery.error ?? crewsQuery.error;
  const categoryRows = report?.categoryRows.filter((row) => row.count > 0) ?? [];
    const levelRows = report?.levelRows ?? [];
    const statusRows = report?.statusRows ?? [];
  const totalIssues = report ? Object.values(report.byCategory).reduce((sum, count) => sum + count, 0) : 0;
  const allIssueIds = report ? uniqueIds(report.categoryRows.flatMap((row) => row.issueIds)) : [];

  function openIssues(ids: number[]) {
    if (ids.length === 0) return;
    router.push(`/web/p/${projectId}/issues?ids=${encodeURIComponent(uniqueIds(ids).join(','))}` as never);
  }

  function openTask(taskId: number) {
    router.push(`/web/p/${projectId}/trace?taskId=${taskId}` as never);
  }

  if (!validProjectId) return <Text style={styles.state}>Không tìm thấy dự án.</Text>;
  if (!canView) return <Text style={styles.state}>Bạn không có quyền xem Báo cáo vướng mắc trên Web.</Text>;

  const categoryColumns: DataColumn<CategoryRow>[] = [
    { key: 'category', label: 'Loại', width: 150, sortValue: (row) => row.label, render: (row) => <Text numberOfLines={2} style={styles.tableText}>{row.label}</Text> },
    { key: 'count', label: 'Số', width: 80, sortValue: (row) => row.count, render: (row) => <LinkedCount count={row.count} ids={row.issueIds} onPress={openIssues} /> },
  ];
  const levelColumns: DataColumn<LevelRow>[] = [
    { key: 'level', label: 'Cấp', width: 150, sortValue: (row) => row.label, render: (row) => <Text style={styles.tableText}>{row.label}</Text> },
    { key: 'count', label: 'Số', width: 80, sortValue: (row) => row.count, render: (row) => <LinkedCount count={row.count} ids={row.issueIds} onPress={openIssues} /> },
  ];
  const statusColumns: DataColumn<StatusRow>[] = [
    { key: 'status', label: 'Trạng thái', width: 150, sortValue: (row) => row.label, render: (row) => <Text style={styles.tableText}>{row.label}</Text> },
    { key: 'count', label: 'Số', width: 80, sortValue: (row) => row.count, render: (row) => <LinkedCount count={row.count} ids={row.issueIds} onPress={openIssues} /> },
  ];
  const overdueColumns: DataColumn<OverdueRow>[] = [
    { key: 'content', label: 'Nội dung', width: 260, sortValue: (row) => row.content, render: (row) => <Text numberOfLines={1} style={styles.tableText}>{row.content}</Text> },
    { key: 'task', label: 'Công việc', width: 90, sortValue: (row) => row.taskCode, render: (row) => <Text style={styles.tableText}>{row.taskCode}</Text> },
    { key: 'category', label: 'Loại', width: 90, sortValue: (row) => ISSUE_CATEGORY_LABEL[row.category as (typeof ISSUE_CATEGORIES)[number]], render: (row) => <Text style={styles.tableText}>{ISSUE_CATEGORY_LABEL[row.category as (typeof ISSUE_CATEGORIES)[number]]}</Text> },
    { key: 'level', label: 'Cấp', width: 100, sortValue: (row) => ISSUE_LEVEL_LABEL[row.level as (typeof ISSUE_LEVELS)[number]], render: (row) => <Text style={styles.tableText}>{ISSUE_LEVEL_LABEL[row.level as (typeof ISSUE_LEVELS)[number]]}</Text> },
    { key: 'blocking', label: 'Chặn', width: 70, sortValue: (row) => row.isBlocking, render: (row) => <Text style={styles.tableText}>{row.isBlocking ? 'Có' : 'Không'}</Text> },
    { key: 'status', label: 'Trạng thái', width: 110, sortValue: (row) => ISSUE_STATUS_LABEL[row.status as (typeof ISSUE_STATUSES)[number]], render: (row) => <StatusChip label={ISSUE_STATUS_LABEL[row.status as (typeof ISSUE_STATUSES)[number]]} /> },
    { key: 'recordedAt', label: 'Ghi lúc', width: 130, sortValue: (row) => Date.parse(row.recordedAt), render: (row) => <Text style={styles.tableText}>{fmtDateTime(row.recordedAt)}</Text> },
    { key: 'wait', label: 'Chờ (giờ)', width: 130, sortValue: (row) => row.waitHours, render: (row) => <Text style={styles.tableText}>{formatHours(row.waitHours)}</Text> },
    { key: 'overdue', label: 'Quá hạn (giờ)', width: 100, sortValue: (row) => row.overdueHours, render: (row) => <Text style={styles.overdueText}>{formatHours(row.overdueHours)}</Text> },
    { key: 'escalations', label: 'Chuyển cấp', width: 72, sortValue: (row) => row.escalationCount, render: (row) => <Text style={styles.tableText}>{fmtNumber(row.escalationCount)}</Text> },
  ];
  const lateTaskColumns: DataColumn<LateTaskRow>[] = [
    { key: 'task', label: 'Công việc', width: 180, sortValue: (row) => row.taskCode, render: (row) => <TaskCell code={row.taskCode} name={row.taskName} /> },
    { key: 'area', label: 'Khu vực', width: 112, sortValue: (row) => row.areaCode, render: (row) => <Text numberOfLines={2} style={styles.tableText}>{row.areaCode} · {row.areaName}</Text> },
    { key: 'crew', label: 'Tổ', width: 110, sortValue: (row) => row.crewCode, render: (row) => <Text numberOfLines={2} style={styles.tableText}>{row.crewCode ? `${row.crewCode} · ${row.crewName ?? ''}` : 'Chưa phân Tổ'}</Text> },
    { key: 'late', label: 'Tình trạng trễ', width: 150, sortValue: (row) => row.isOverdue, render: (row) => <Text style={row.isOverdue ? styles.overdueText : styles.tableText}>{row.isOverdue ? 'Đang quá hạn' : 'Thi công xong trễ hạn'}</Text> },
    { key: 'due', label: 'Hạn hiệu lực', width: 112, sortValue: (row) => row.effectiveDueDate, render: (row) => <Text style={styles.tableText}>{row.effectiveDueDate ? fmtDate(row.effectiveDueDate) : 'Chưa có'}</Text> },
    { key: 'issues', label: 'Số vướng mắc', width: 106, interactiveContent: true, sortValue: (row) => row.issueCount, render: (row) => <LinkedCount count={row.issueCount} ids={row.issueIds} onPress={openIssues} /> },
    { key: 'openBlocking', label: 'Đang mở / Chặn', width: 112, sortValue: (row) => row.openIssueCount, render: (row) => <Text style={styles.tableText}>{fmtNumber(row.openIssueCount)} / {fmtNumber(row.blockingIssueCount)}</Text> },
    { key: 'categories', label: 'Loại vướng mắc', width: 196, sortValue: (row) => row.categories.map((item) => ISSUE_CATEGORY_LABEL[item as (typeof ISSUE_CATEGORIES)[number]]).join(", "), render: (row) => <Text numberOfLines={2} style={styles.tableText}>{row.categories.map((item) => ISSUE_CATEGORY_LABEL[item as (typeof ISSUE_CATEGORIES)[number]]).join(', ') || 'Chưa có'}</Text> },
  ];

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={[styles.heading, compact && styles.headingCompact]}>
        <Text style={styles.title}>Báo cáo</Text>
          <Pressable disabled={!dateRangeValid} accessibilityRole="button" accessibilityState={{ disabled: !dateRangeValid }} onPress={() => setExportOpen(true)} style={[styles.exportButton, !dateRangeValid && { opacity: 0.55 }]}>
          <Text style={styles.exportText}>Xuất Excel</Text>
        </Pressable>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator style={styles.tabs} contentContainerStyle={styles.tabList}>
        <ReportTab label="Báo cáo tiến độ" onPress={() => router.push(`/web/p/${projectId}/reports/progress` as never)} />
        <ReportTab label="Báo cáo chất lượng" onPress={() => router.push(`/web/p/${projectId}/reports/quality` as never)} />
        <ReportTab label="Báo cáo vướng mắc" active />
      </ScrollView>

      <View style={styles.filters}>
        <View style={[styles.filterRow, compact && styles.filterRowCompact]}>
          <DateField label="Từ ngày" value={fromText} onChange={setFromText} />
          <DateField label="Đến ngày" value={toText} onChange={setToText} />
          <FilterSelect label="Loại vướng mắc" value={category} options={categoryOptions} onChange={setCategory} />
          <FilterSelect label="Cấp xử lý" value={level} options={levelOptions} onChange={setLevel} />
          <FilterSelect label="Trạng thái" value={status} options={statusOptions} onChange={setStatus} />
        </View>
        <View style={[styles.filterRow, compact && styles.filterRowCompact]}>
          <FilterSelect label="Khu vực" value={areaId} options={areaOptions} onChange={setAreaId} />
          <FilterSelect label="Tổ" value={crewId} options={crewOptions} onChange={setCrewId} />
        </View>
      </View>
      {!dateRangeValid ? <Text accessibilityRole="alert" style={styles.error}>Nhập khoảng ngày hợp lệ theo định dạng dd/mm/yyyy.</Text> : null}

      {error ? <Text accessibilityRole="alert" style={styles.error}>{error instanceof Error ? error.message : 'Không tải được Báo cáo vướng mắc.'}</Text> : null}
      {reportQuery.isLoading && !report ? <View style={styles.loading}><ActivityIndicator color={color.primary} /><Text style={styles.tableText}>Đang tổng hợp Báo cáo vướng mắc…</Text></View> : null}
      {!reportQuery.isLoading && !report && !error && dateRangeValid ? <Text style={styles.error}>Dữ liệu Báo cáo vướng mắc không đúng định dạng.</Text> : null}

      {report ? <>
        <View style={[styles.metricGrid, compact && styles.metricGridCompact]}>
          <MetricCard label="Vướng mắc" value={fmtNumber(totalIssues)} ids={allIssueIds} onPress={openIssues} />
          <MetricCard label="Đang mở quá hạn" value={fmtNumber(report.overdueOpen.length)} ids={report.overdueOpen.map((row) => row.issueId)} onPress={openIssues} />
          <MetricCard label="Thời gian xử lý trung bình" value={formatHours(report.resolveHours.avg)} detail={`${fmtNumber(report.resolveHours.closedCount)} vướng mắc đã đóng`} ids={report.resolveHours.issueIds} onPress={openIssues} />
          <MetricCard label="Thời gian xử lý lâu nhất" value={formatHours(report.resolveHours.max)} ids={report.resolveHours.issueIds} onPress={openIssues} />
          <MetricCard label="Số lần chuyển cấp" value={fmtNumber(report.escalationSummary.totalEscalations)} detail={`${fmtNumber(report.escalationSummary.escalatedIssueCount)} vướng mắc có chuyển cấp`} ids={report.escalationSummary.escalatedIssueIds} onPress={openIssues} />
        </View>

        <View style={[styles.distributionRow, compact && styles.distributionRowCompact]}>
          <View style={styles.distributionPanel}>
            <SectionHeading title="Theo loại" />
            <DataTable columns={categoryColumns} rows={categoryRows} tableWidth={230} getRowKey={(row) => row.category} emptyLabel="Chưa có vướng mắc trong kỳ." />
          </View>
          <View style={styles.distributionPanel}>
            <SectionHeading title="Theo cấp" />
            <DataTable columns={levelColumns} rows={levelRows} tableWidth={230} getRowKey={(row) => row.level} emptyLabel="Chưa có vướng mắc trong kỳ." />
          </View>
          <View style={styles.distributionPanel}>
            <SectionHeading title="Theo trạng thái" />
            <DataTable columns={statusColumns} rows={statusRows} tableWidth={230} getRowKey={(row) => row.status} emptyLabel="Chưa có vướng mắc trong kỳ." />
          </View>
        </View>

        <View style={styles.panel}>
          <SectionHeading title="Danh sách vướng mắc" />
          <DataTable columns={overdueColumns} rows={report.overdueOpen} tableWidth={1152} rowHeight={56}
            getRowKey={(row) => row.issueId} onRowPress={(row) => openIssues([row.issueId])}
            emptyLabel="Chưa có vướng mắc đang mở quá hạn trong phạm vi đã chọn." />
        </View>

        <View style={styles.panel}>
          <SectionHeading title="Vướng mắc theo Công việc trễ hạn" />
          {report.byLateTask.length > 0
            ? <DataTable columns={lateTaskColumns} rows={report.byLateTask} tableWidth={1078} rowHeight={56}
              getRowKey={(row) => row.taskId} onRowPress={(row) => openTask(row.taskId)} />
            : <Text style={styles.emptyText}>Không có Công việc trễ hạn trong khoảng thời gian này.</Text>}
        </View>

        <Text style={styles.footnote}>Thời gian xử lý tính từ lúc ghi nhận (Mới) đến lúc Đã đóng, chỉ với vướng mắc đã đóng. Đang mở quá hạn: chưa xử lý xong quá ngưỡng của dự án.</Text>
      </> : null}
        <ExcelExportDialog
          visible={exportOpen}
          reportTitle="Báo cáo vướng mắc"
          filterSummary={`Từ ${fmtDate(from ?? initialPeriod.from)} đến ${fmtDate(to ?? initialPeriod.to)}; Khu vực: ${areaOptions.find((option) => option.value === areaId)?.label ?? 'Tất cả'}; Tổ: ${crewOptions.find((option) => option.value === crewId)?.label ?? 'Tất cả'}; Loại vướng mắc: ${categoryOptions.find((option) => option.value === category)?.label ?? 'Tất cả'}; Cấp xử lý: ${levelOptions.find((option) => option.value === level)?.label ?? 'Tất cả'}; Trạng thái: ${statusOptions.find((option) => option.value === status)?.label ?? 'Tất cả'}`}
          onCancel={() => setExportOpen(false)}
          onExport={() => downloadExcelExport({ ...params, report: 'issues' })}
        />
      </ScrollView>
  );
}

function ReportTab({ label, active = false, onPress }: { label: string; active?: boolean; onPress?(): void }) {
  return (
    <Pressable disabled={active} onPress={onPress} accessibilityRole="tab" accessibilityState={{ selected: active, disabled: active }} style={[styles.tab, active && styles.tabActive]}>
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

function FilterSelect({ label, value, options, onChange }: { label: string; value: string; options: SelectOption[]; onChange(value: string): void }) {
  return <View style={styles.filterField}><SelectField label={label} value={value} options={options} allOptionValue="" onChange={onChange} style={styles.selectInput} /></View>;
}

function MetricCard({ label, value, detail, ids, onPress }: { label: string; value: string; detail?: string; ids: number[]; onPress(ids: number[]): void }) {
  const enabled = ids.length > 0;
  return (
    <View style={styles.metricCard}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text numberOfLines={1} style={styles.metricValue}>{value}</Text>
      {detail ? <Text style={styles.metricDetail}>{detail}</Text> : null}
      <Pressable disabled={!enabled} accessibilityRole={enabled ? 'button' : undefined} onPress={() => onPress(ids)} style={styles.metricFooter}>
        {enabled ? <Text style={styles.metricLink}>Xem danh sách ›</Text> : null}
      </Pressable>
    </View>
  );
}

function LinkedCount({ count, ids, onPress }: { count: number; ids: number[]; onPress(ids: number[]): void }) {
  return ids.length > 0
    ? <Pressable accessibilityRole="button" onPress={() => onPress(ids)}><Text style={styles.linkText}>{fmtNumber(count)}</Text></Pressable>
    : <Text style={styles.tableText}>{fmtNumber(count)}</Text>;
}

function TaskCell({ code, name }: { code: string; name: string }) {
  return <View style={styles.taskCell}><Text style={styles.taskCode}>{code}</Text><Text numberOfLines={2} style={styles.tableText}>{name}</Text></View>;
}

function SectionHeading({ title }: { title: string }) {
  return <Text style={styles.sectionTitle}>{title}</Text>;
}

function currentVietnamMonth(): { from: string; to: string } {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const [year, month] = today.split('-').map(Number);
  return { from: `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01`, to: today };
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

function formatHours(value: number | null): string {
  return value === null ? 'Chưa có' : `${fmtNumber(value)} giờ`;
}

function uniqueIds(ids: number[]): number[] {
  return [...new Set(ids)];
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
  filters: { gap: 12 },
  filterRow: { flexDirection: 'row', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 },
  filterRowCompact: { alignItems: 'stretch', flexDirection: 'column' },
  filterField: { width: 200, minWidth: 160, gap: 6 },
  filterLabel: { color: '#1A1A1A', fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  dateInput: { width: '100%', height: 36, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, borderWidth: 1, borderColor: '#D4D4D4', borderRadius: 8, backgroundColor: '#FFFFFF' },
  dateText: { flex: 1, minWidth: 0, color: '#1A1A1A', fontFamily: font.family, fontSize: 14, lineHeight: 20, outlineStyle: 'none' } as never,
  calendarIcon: { color: '#5C5C5C', fontFamily: font.family, fontSize: 16, lineHeight: 20 },
  selectInput: { width: '100%', height: 36, minHeight: 36, borderRadius: 8, paddingHorizontal: 12 },
  metricGrid: { flexDirection: 'row', flexWrap: 'nowrap', gap: 16 },
  metricGridCompact: { flexWrap: 'wrap' },
  metricCard: { flex: 1, minWidth: 170, minHeight: 118, justifyContent: 'space-between', gap: 4, padding: 16, borderWidth: 1, borderColor: '#D4D4D4', borderRadius: 8, backgroundColor: '#FFFFFF' },
  metricLabel: { minHeight: 40, color: '#5C5C5C', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  metricValue: { color: '#1D4ED8', fontFamily: font.family, fontSize: 30, lineHeight: 38, fontWeight: '600' },
  metricDetail: { color: '#5C5C5C', fontFamily: font.family, fontSize: 12, lineHeight: 16 },
  metricFooter: { minHeight: 16, justifyContent: 'flex-end' },
  metricLink: { color: '#1D4ED8', fontFamily: font.family, fontSize: 12, lineHeight: 16, fontWeight: '600' },
    distributionRow: { flexDirection: 'row', gap: 24, alignItems: 'flex-start' },
  distributionRowCompact: { flexDirection: 'column' },
    distributionPanel: { width: 230, gap: 10 },
  panel: { minWidth: 0, gap: 10, backgroundColor: '#FFFFFF' },
  sectionTitle: { color: '#1A1A1A', fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  tableText: { color: '#1A1A1A', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
    emptyText: { color: '#5C5C5C', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  taskCell: { gap: 2 },
  taskCode: { color: '#1A1A1A', fontFamily: font.family, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  linkText: { color: '#1D4ED8', fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  overdueText: { color: '#B91C1C', fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  footnote: { color: '#5C5C5C', fontFamily: font.family, fontSize: 12, lineHeight: 18 },
  loading: { minHeight: 120, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 },
  error: { color: '#991B1B', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  state: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
});
