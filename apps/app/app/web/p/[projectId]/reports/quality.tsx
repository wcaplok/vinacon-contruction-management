// MH-W23 Báo cáo chất lượng (Web)
import { useEffect, useMemo, useRef, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { SCREENS } from '@vinacon/shared';
import {
  ActivityIndicator,
  Modal,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { z } from 'zod';
import { useQ } from '../../../../../src/api/hooks';
import { downloadExcelExport, downloadInspectionPdf } from '../../../../../src/api/client';
import { fmtDate, fmtDateTime, fmtNumber } from '../../../../../src/format';
import { getStoredToken } from '../../../../../src/session-storage';
import { useSession } from '../../../../../src/session';
import { AuthImage } from '../../../../../src/ui/AuthImage';
import { DataTable, type DataColumn } from '../../../../../src/ui/DataTable';
import { ExcelExportDialog } from '../../../../../src/ui/ExcelExportDialog';
import { SelectField, type SelectOption } from '../../../../../src/ui/SelectField';
import { color, font } from '../../../../../src/ui/theme';

export const SCREEN = SCREENS.find((screen) => screen.code === 'MH-W23')!;

const structureSchema = z.object({
  sections: z.array(z.object({
    isActive: z.boolean(),
    areas: z.array(z.object({ id: z.number(), code: z.string(), name: z.string(), isActive: z.boolean() })),
  })),
});
const crewsSchema = z.array(z.object({
  crewId: z.number(), code: z.string(), name: z.string(), leftOn: z.string().nullable(),
}));
const workTypesSchema = z.array(z.object({ id: z.number(), code: z.string(), name: z.string(), isActive: z.boolean() }));
  const idsSchema = z.array(z.number());
  const summarySchema = z.object({
    firstPassTotal: z.number(),
    firstPassPassed: z.number(),
    firstPassRate: z.number().nullable(),
    reworkCount: z.number(),
    externalCauseCount: z.number(),
    firstPassTaskIds: idsSchema,
    firstPassPassedTaskIds: idsSchema,
    reworkTaskIds: idsSchema,
    externalCauseTaskIds: idsSchema,
  });
const groupSchema = z.object({
  firstPassTotal: z.number(),
  firstPassPassed: z.number(),
  firstPassRate: z.number().nullable(),
  reworkCount: z.number(),
  externalCauseCount: z.number(),
  totalFailCount: z.number(),
  firstPassTaskIds: idsSchema,
  firstPassPassedTaskIds: idsSchema,
  reworkTaskIds: idsSchema,
  externalCauseTaskIds: idsSchema,
});
const photoSchema = z.object({
  fileKey: z.string(), url: z.string(), criterionId: z.number().nullable(), takenAt: z.string(),
});
const reportSchema = z.object({
    summary: summarySchema,
  byCrew: z.array(groupSchema.extend({ crewId: z.number(), crewCode: z.string(), crewName: z.string() })),
  byWorkType: z.array(groupSchema.extend({ workTypeId: z.number(), workTypeCode: z.string(), workTypeName: z.string() })),
  waitHours: z.object({ avg: z.number().nullable(), max: z.number().nullable(), inspectedRequestCount: z.number(), taskIds: idsSchema }),
  failures: z.array(z.object({
    inspectionId: z.number(), taskId: z.number(), taskCode: z.string(), taskName: z.string(),
    areaCode: z.string(), areaName: z.string(), workTypeCode: z.string(), workTypeName: z.string(),
    pointId: z.number(), pointName: z.string(), timing: z.enum(['BEFORE', 'AFTER']), attemptNo: z.number(),
    crewId: z.number(), crewCode: z.string(), crewName: z.string(), inspectorId: z.number(), inspectorName: z.string(),
    recordedAt: z.string(), externalCause: z.boolean(), criterion: z.string(), defect: z.string(),
    criteria: z.array(z.object({ criterionId: z.number(), content: z.string(), defectDescription: z.string() })),
    photos: z.array(photoSchema),
  })),
  weekly: z.array(z.object({
    weekStart: z.string(), weekEnd: z.string(), weekLabel: z.string(),
    firstPassTotal: z.number(), firstPassPassed: z.number(), firstPassRate: z.number().nullable(),
    reworkCount: z.number(), externalCauseCount: z.number(), totalFailCount: z.number(),
    waitHoursAvg: z.number().nullable(), waitHoursMax: z.number().nullable(),
    firstPassTaskIds: idsSchema, reworkTaskIds: idsSchema, externalCauseTaskIds: idsSchema,
  })),
});

type QualityReport = z.infer<typeof reportSchema>;
type FailureRow = QualityReport['failures'][number];
type GroupRow = {
  id: number;
  code: string;
  name: string;
  firstPassTotal: number;
  firstPassPassed: number;
  firstPassRate: number | null;
  reworkCount: number;
  externalCauseCount: number;
  firstPassTaskIds: number[];
  firstPassPassedTaskIds: number[];
  reworkTaskIds: number[];
  externalCauseTaskIds: number[];
};
type WeeklyRow = QualityReport['weekly'][number];

const timingOptions: SelectOption[] = [
  { value: '', label: 'Tất cả' },
  { value: 'BEFORE', label: 'Trước thi công' },
  { value: 'AFTER', label: 'Sau thi công' },
];
const groupOptions: SelectOption[] = [
  { value: 'CREW', label: 'Tổ' },
  { value: 'WORK_TYPE', label: 'Loại công việc' },
];

export default function WebQualityReportScreen() {
  const { projectId: rawProjectId } = useLocalSearchParams<{ projectId: string }>();
  const projectId = Number(rawProjectId);
  const validProjectId = Number.isSafeInteger(projectId) && projectId > 0;
  const { width } = useWindowDimensions();
  const compact = width < 1120;
  const { me } = useSession();
  const projectMember = me?.projects.find((project) => project.id === projectId);
  const roles = projectMember?.roles ?? [];
  const isCoordinator = roles.includes('COORDINATOR');
  const isQc = roles.includes('QC') && !roles.includes('PROJECT_MANAGER') && !roles.includes('COORDINATOR');
  const canView = Boolean(roles.some((role) => role === 'PROJECT_MANAGER' || role === 'COORDINATOR' || role === 'QC')) && me?.channel === 'WEB';
  const allowedAreaIds = new Set(projectMember?.areaIds ?? []);
  const initialWeek = useMemo(() => currentVietnamWeek(), []);
  const [fromText, setFromText] = useState(fmtDate(initialWeek.from));
  const [toText, setToText] = useState(fmtDate(initialWeek.to));
  const [areaId, setAreaId] = useState('');
  const [crewId, setCrewId] = useState('');
  const [workTypeId, setWorkTypeId] = useState('');
  const [timing, setTiming] = useState('');
  const [groupBy, setGroupBy] = useState<'CREW' | 'WORK_TYPE'>('CREW');
  const [activeFailure, setActiveFailure] = useState<FailureRow | null>(null);
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);
  const [token, setToken] = useState<string | null>(null);
    const [exportOpen, setExportOpen] = useState(false);
    const [pdfExportError, setPdfExportError] = useState<string | null>(null);
  const { height } = useWindowDimensions();

  const from = parseVietnameseDate(fromText);
  const to = parseVietnameseDate(toText);
  const dateRangeValid = Boolean(from && to && from <= to);
  const params = useMemo(() => ({
    projectId,
    from: from ?? initialWeek.from,
    to: to ?? initialWeek.to,
    ...(areaId ? { areaId: Number(areaId) } : {}),
    ...(crewId ? { crewId: Number(crewId) } : {}),
    ...(workTypeId ? { workTypeId: Number(workTypeId) } : {}),
    ...(timing ? { timing: timing as 'BEFORE' | 'AFTER' } : {}),
  }), [projectId, from, to, areaId, crewId, workTypeId, timing, initialWeek.from, initialWeek.to]);
  const reportQuery = useQ('REPORT_QUALITY', params, { enabled: validProjectId && canView && dateRangeValid });
  const structureQuery = useQ('PROJECT_STRUCTURE', { projectId }, { enabled: validProjectId && canView });
  const crewsQuery = useQ('PROJECT_CREWS', { projectId, includeLeft: true }, { enabled: validProjectId && canView });
  const workTypesQuery = useQ('WORK_TYPES', { projectId }, { enabled: validProjectId && canView });

  const reportResult = reportSchema.safeParse(reportQuery.data);
  const report = reportResult.success ? reportResult.data : null;
  const structureResult = structureSchema.safeParse(structureQuery.data);
  const areas = structureResult.success
    ? structureResult.data.sections.filter((section) => section.isActive).flatMap((section) => section.areas)
      .filter((area) => area.isActive && (!isCoordinator || allowedAreaIds.has(area.id)))
    : [];
  const crewResult = crewsSchema.safeParse(crewsQuery.data);
  const crews = crewResult.success ? crewResult.data : [];
  const workTypeResult = workTypesSchema.safeParse(workTypesQuery.data);
  const workTypes = workTypeResult.success ? workTypeResult.data : [];
  const areaOptions: SelectOption[] = [{ value: '', label: 'Tất cả' }, ...areas.map((area) => ({ value: String(area.id), label: `${area.code} · ${area.name}` }))];
  const crewOptions: SelectOption[] = [{ value: '', label: 'Tất cả' }, ...crews.map((crew) => ({
    value: String(crew.crewId), label: `${crew.code} · ${crew.name}${crew.leftOn ? ' · Đã rời dự án' : ''}`,
  }))];
  const workTypeOptions: SelectOption[] = [{ value: '', label: 'Tất cả' }, ...workTypes.map((workType) => ({ value: String(workType.id), label: `${workType.code} · ${workType.name}` }))];
  const error = reportQuery.error ?? structureQuery.error ?? crewsQuery.error ?? workTypesQuery.error;

  useEffect(() => {
    if (!activeFailure) return;
    setActivePhotoIndex(0);
    let active = true;
    void getStoredToken().then((value) => { if (active) setToken(value); }).catch(() => { if (active) setToken(null); });
    return () => { active = false; };
  }, [activeFailure]);

  const groupRows: GroupRow[] = report
    ? groupBy === 'CREW'
      ? report.byCrew.map((row) => ({
        id: row.crewId, code: row.crewCode, name: row.crewName, firstPassTotal: row.firstPassTotal,
        firstPassPassed: row.firstPassPassed, firstPassRate: row.firstPassRate, reworkCount: row.reworkCount,
        externalCauseCount: row.externalCauseCount, firstPassTaskIds: row.firstPassTaskIds,
        firstPassPassedTaskIds: row.firstPassPassedTaskIds, reworkTaskIds: row.reworkTaskIds,
        externalCauseTaskIds: row.externalCauseTaskIds,
      }))
      : report.byWorkType.map((row) => ({
        id: row.workTypeId, code: row.workTypeCode, name: row.workTypeName, firstPassTotal: row.firstPassTotal,
        firstPassPassed: row.firstPassPassed, firstPassRate: row.firstPassRate, reworkCount: row.reworkCount,
        externalCauseCount: row.externalCauseCount, firstPassTaskIds: row.firstPassTaskIds,
        firstPassPassedTaskIds: row.firstPassPassedTaskIds, reworkTaskIds: row.reworkTaskIds,
        externalCauseTaskIds: row.externalCauseTaskIds,
      }))
    : [];

  function openTasks(ids: number[]) {
    if (ids.length === 0) return;
    const selectedArea = areaOptions.find((option) => option.value === areaId)?.label ?? 'Tất cả';
    const selectedCrew = crewOptions.find((option) => option.value === crewId)?.label ?? 'Tất cả';
    const selectedWorkType = workTypeOptions.find((option) => option.value === workTypeId)?.label ?? 'Tất cả';
    const selectedTiming = timingOptions.find((option) => option.value === timing)?.label ?? 'Tất cả';
    const query = new URLSearchParams({
      ids: ids.join(','),
      traceFromScreen: 'MH-W23',
      traceTitle: 'Danh sách Công việc',
      traceMetric: 'Báo cáo chất lượng',
      traceFilters: `Từ ${fmtDate(from ?? initialWeek.from)} đến ${fmtDate(to ?? initialWeek.to)}, Tổ ${selectedCrew}, Loại công việc ${selectedWorkType}, Khu vực ${selectedArea}, Loại mốc ${selectedTiming}`,
    });
    router.push(`/web/p/${projectId}/trace?${query.toString()}` as never);
  }

  function showFailure(row: FailureRow) {
    if (row.photos.length === 0) return;
    setActiveFailure(row);
  }

    async function exportInspectionPdf(inspectionId: number): Promise<void> {
      setPdfExportError(null);
      try {
        await downloadInspectionPdf({ inspectionId });
      } catch (cause) {
        setPdfExportError(cause instanceof Error ? cause.message : 'Không tải được phiếu PDF.');
      }
    }

  if (!validProjectId) return <Text style={styles.state}>Không tìm thấy dự án.</Text>;
  if (!canView) return <Text style={styles.state}>Bạn không có quyền xem Báo cáo chất lượng trên Web.</Text>;

  const groupColumns: DataColumn<GroupRow>[] = [
    { key: 'group', label: groupBy === 'CREW' ? 'Tổ' : 'Loại công việc', width: 200, sortValue: (row) => row.name, render: (row) => <Text numberOfLines={1} style={styles.tableText}>{row.name}</Text> },
    { key: 'total', label: 'Mốc đã kiểm', width: 130, sortValue: (row) => row.firstPassTotal, render: (row) => <LinkedCount count={row.firstPassTotal} ids={row.firstPassTaskIds} onPress={openTasks} /> },
    { key: 'passed', label: 'Đạt ngay lần đầu', width: 150, sortValue: (row) => row.firstPassPassed, render: (row) => <LinkedCount count={row.firstPassPassed} ids={row.firstPassPassedTaskIds} onPress={openTasks} /> },
    { key: 'rate', label: 'Tỷ lệ', width: 110, sortValue: (row) => row.firstPassRate, render: (row) => <Text style={styles.tableText}>{formatPercent(row.firstPassRate)}</Text> },
    { key: 'rework', label: 'Lần làm lại', width: 130, sortValue: (row) => row.reworkCount, render: (row) => <LinkedCount count={row.reworkCount} ids={row.reworkTaskIds} onPress={openTasks} /> },
    { key: 'external', label: 'Do nguyên nhân ngoài Tổ', width: 200, sortValue: (row) => row.externalCauseCount, render: (row) => <LinkedCount count={row.externalCauseCount} ids={row.externalCauseTaskIds} onPress={openTasks} /> },
  ];
  const weeklyColumns: DataColumn<WeeklyRow>[] = [
    { key: 'week', label: 'Tuần', width: 200, sortValue: (row) => row.weekStart, render: (row) => <Text style={styles.tableText}>{row.weekLabel}</Text> },
    { key: 'total', label: 'Mốc đã kiểm', width: 130, sortValue: (row) => row.firstPassTotal, render: (row) => <LinkedCount count={row.firstPassTotal} ids={row.firstPassTaskIds} onPress={openTasks} /> },
    { key: 'passed', label: 'Đạt ngay lần đầu', width: 150, sortValue: (row) => row.firstPassPassed, render: (row) => <LinkedCount count={row.firstPassPassed} ids={row.firstPassTaskIds} onPress={openTasks} /> },
    { key: 'rate', label: 'Tỷ lệ', width: 110, sortValue: (row) => row.firstPassRate, render: (row) => <Text style={styles.tableText}>{formatPercent(row.firstPassRate)}</Text> },
    { key: 'rework', label: 'Lần làm lại', width: 130, sortValue: (row) => row.reworkCount, render: (row) => <LinkedCount count={row.reworkCount} ids={row.reworkTaskIds} onPress={openTasks} /> },
    { key: 'wait', label: 'Chờ kiểm trung bình', width: 200, sortValue: (row) => row.waitHoursAvg, render: (row) => <Text style={styles.tableText}>{formatHours(row.waitHoursAvg)}</Text> },
  ];
  const failureColumns: DataColumn<FailureRow>[] = [
    { key: 'task', label: 'Công việc', width: 90, sortValue: (row) => row.taskCode, render: (row) => <Text numberOfLines={1} style={styles.tableText}>{row.taskCode}</Text> },
    { key: 'point', label: 'Mốc kiểm', width: 170, sortValue: (row) => row.pointName, render: (row) => <Text numberOfLines={2} style={styles.tableText}>{row.pointName} · Lần {row.attemptNo}</Text> },
    { key: 'criterion', label: 'Tiêu chí lỗi', width: 160, sortValue: (row) => row.criterion, render: (row) => <Text numberOfLines={2} style={styles.tableText}>{row.criterion || 'Chưa có'}</Text> },
    { key: 'defect', label: 'Mô tả lỗi', width: 150, sortValue: (row) => row.defect, render: (row) => <Text numberOfLines={2} style={styles.tableText}>{row.defect || 'Chưa có'}</Text> },
    { key: 'crew', label: 'Tổ', width: 120, sortValue: (row) => row.crewName, render: (row) => <Text numberOfLines={2} style={styles.tableText}>{row.crewName}</Text> },
    { key: 'inspector', label: 'Người kiểm', width: 140, sortValue: (row) => row.inspectorName, render: (row) => <Text numberOfLines={2} style={styles.tableText}>{row.inspectorName}</Text> },
    { key: 'recordedAt', label: 'Thời điểm', width: 100, sortValue: (row) => Date.parse(row.recordedAt), render: (row) => <Text style={styles.tableText}>{fmtDateTime(row.recordedAt)}</Text> },
    { key: 'photos', label: 'Ảnh', width: 60, sortValue: (row) => row.photos.length, render: (row) => <InlineAction label={`${row.photos.length} ảnh`} disabled={row.photos.length === 0} onPress={() => showFailure(row)} /> },
    { key: 'external', label: 'Ngoài Tổ', width: 70, sortValue: (row) => row.externalCause, render: (row) => <Text style={styles.tableText}>{row.externalCause ? 'Có' : 'Không'}</Text> },
      { key: 'pdf', label: 'Phiếu', width: 92, render: (row) => <InlineAction label="Phiếu PDF" accessibilityLabel={`Xuất phiếu PDF lần kiểm ${row.inspectionId}`} onPress={() => void exportInspectionPdf(row.inspectionId)} /> },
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
        <ReportTab label="Báo cáo tiến độ" disabled={isQc} onPress={() => router.push(`/web/p/${projectId}/reports/progress` as never)} />
        <ReportTab label="Báo cáo chất lượng" active />
          <ReportTab label="Báo cáo vướng mắc" disabled={isQc} onPress={() => router.push(`/web/p/${projectId}/reports/issues` as never)} />
      </ScrollView>

      <View style={[styles.filterRow, compact && styles.filterRowCompact]}>
        <DateField label="Từ ngày" value={fromText} onChange={setFromText} />
        <DateField label="Đến ngày" value={toText} onChange={setToText} />
        <FilterSelect label="Tổ" value={crewId} options={crewOptions} onChange={setCrewId} />
        <FilterSelect label="Loại công việc" value={workTypeId} options={workTypeOptions} onChange={setWorkTypeId} />
        <FilterSelect label="Khu vực" value={areaId} options={areaOptions} onChange={setAreaId} />
        <FilterSelect label="Loại mốc" value={timing} options={timingOptions} onChange={setTiming} />
      </View>
      {!dateRangeValid ? <Text accessibilityRole="alert" style={styles.error}>Nhập khoảng ngày hợp lệ theo định dạng dd/mm/yyyy.</Text> : null}

      {error ? <Text accessibilityRole="alert" style={styles.error}>{error instanceof Error ? error.message : 'Không tải được Báo cáo chất lượng.'}</Text> : null}
      {reportQuery.isLoading && !report ? <View style={styles.loading}><ActivityIndicator color={color.primary} /><Text style={styles.tableText}>Đang tổng hợp Báo cáo chất lượng…</Text></View> : null}
      {!reportQuery.isLoading && !report && !error && dateRangeValid ? <Text style={styles.error}>Dữ liệu Báo cáo chất lượng không đúng định dạng.</Text> : null}

      {report ? <>
        <View style={styles.metricGrid}>
          <MetricCard
            label="Đạt ở lần kiểm đầu"
            value={formatPercent(report.summary.firstPassRate)}
            detail={`${fmtNumber(report.summary.firstPassPassed)}/${fmtNumber(report.summary.firstPassTotal)} mốc`}
            ids={report.summary.firstPassTaskIds}
            onPress={openTasks}
          />
          <MetricCard label="Lần làm lại tính cho Tổ" value={fmtNumber(report.summary.reworkCount)} ids={report.summary.reworkTaskIds} onPress={openTasks} />
          <MetricCard label="Do nguyên nhân ngoài Tổ" value={fmtNumber(report.summary.externalCauseCount)} ids={report.summary.externalCauseTaskIds} onPress={openTasks} />
          <MetricCard label="Chờ kiểm trung bình" value={formatHours(report.waitHours.avg)} ids={report.waitHours.taskIds} onPress={openTasks} />
          <MetricCard label="Chờ kiểm lâu nhất" value={formatHours(report.waitHours.max)} ids={report.waitHours.taskIds} onPress={openTasks} />
        </View>
        {pdfExportError ? <Text accessibilityRole="alert" style={styles.error}>{pdfExportError}</Text> : null}

        <View style={styles.panel}>
          <SectionHeading title="Tỷ lệ Đạt ở lần kiểm đầu và số lần làm lại" />
          <View style={styles.groupByField}>
            <SelectField label="Nhóm theo" value={groupBy} options={groupOptions} onChange={(value) => setGroupBy(value as 'CREW' | 'WORK_TYPE')} style={styles.selectInput} />
          </View>
          <DataTable columns={groupColumns} rows={groupRows} tableWidth={920} getRowKey={(row) => row.id} emptyLabel="Chưa có số liệu chất lượng trong khoảng thời gian." />
        </View>

        <View style={styles.panel}>
          <SectionHeading title="Theo tuần" />
          <DataTable columns={weeklyColumns} rows={report.weekly} tableWidth={920} getRowKey={(row) => row.weekStart} emptyLabel="Chưa có tuần trong khoảng thời gian." />
        </View>

        <View style={styles.panel}>
          <SectionHeading title="Danh sách lần Không đạt" />
          <DataTable columns={failureColumns} rows={report.failures} tableWidth={1152} rowHeight={64} getRowKey={(row) => row.inspectionId} emptyLabel="Chưa có lần kiểm Không đạt trong khoảng thời gian." />
        </View>

        <Text style={styles.footnote}>Tỷ lệ Đạt ở lần kiểm đầu = số mốc Đạt ngay lần kiểm đầu ÷ số mốc đã kiểm ít nhất một lần. Lần Không đạt có vướng mắc nguyên nhân ngoài Tổ đã đóng không tính cho Tổ, hiển thị ở cột riêng. Thời gian chờ kiểm tính từ lúc vào hàng chờ đến lúc QC nhận kiểm.</Text>
      </> : null}

      <FailurePhotoModal
        failure={activeFailure}
        token={token}
        width={width}
        height={height}
        activeIndex={activePhotoIndex}
        onIndexChange={setActivePhotoIndex}
        onClose={() => setActiveFailure(null)}
      />
        <ExcelExportDialog
          visible={exportOpen}
          reportTitle="Báo cáo chất lượng"
          filterSummary={`Từ ${fmtDate(from ?? initialWeek.from)} đến ${fmtDate(to ?? initialWeek.to)}; Tổ: ${crewOptions.find((option) => option.value === crewId)?.label ?? 'Tất cả'}; Loại công việc: ${workTypeOptions.find((option) => option.value === workTypeId)?.label ?? 'Tất cả'}; Khu vực: ${areaOptions.find((option) => option.value === areaId)?.label ?? 'Tất cả'}; Loại mốc: ${timingOptions.find((option) => option.value === timing)?.label ?? 'Tất cả'}`}
          onCancel={() => setExportOpen(false)}
          onExport={() => downloadExcelExport({ ...params, report: 'quality' })}
        />
      </ScrollView>
  );
}

function ReportTab({ label, active = false, disabled = false, onPress }: { label: string; active?: boolean; disabled?: boolean; onPress?(): void }) {
  return (
    <Pressable disabled={disabled || active} onPress={onPress} accessibilityRole="tab" accessibilityState={{ selected: active, disabled: disabled || active }} style={[styles.tab, active && styles.tabActive]}>
      <Text style={[styles.tabText, active && styles.tabTextActive]}>{label}</Text>
    </Pressable>
  );
}

function DateField({ label, value, onChange }: { label: string; value: string; onChange(value: string): void }) {
  return (
    <View style={styles.filterField}>
      <Text style={styles.filterLabel}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChange}
        placeholder="dd/mm/yyyy"
        style={styles.dateInput}
      />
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
      <Text style={styles.metricValue}>{value}</Text>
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

function InlineAction({ label, onPress, disabled = false, accessibilityLabel }: { label: string; onPress?(): void; disabled?: boolean; accessibilityLabel?: string }) {
  return <Pressable disabled={disabled} accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label} onPress={onPress}><Text style={[styles.linkText, disabled && styles.disabledLink]}>{label}</Text></Pressable>;
}

function SectionHeading({ title }: { title: string }) {
  return <Text style={styles.sectionTitle}>{title}</Text>;
}

function FailurePhotoModal({
  failure,
  token,
  width,
  height,
  activeIndex,
  onIndexChange,
  onClose,
}: {
  failure: FailureRow | null;
  token: string | null;
  width: number;
  height: number;
  activeIndex: number;
  onIndexChange(index: number): void;
  onClose(): void;
}) {
  const slotWidth = Math.max(240, Math.min(592, width - 80));
  const scrollRef = useRef<ScrollView>(null);
  const photoCount = failure?.photos.length ?? 0;
  const [failed, setFailed] = useState<Record<string, boolean>>({});
  useEffect(() => { setFailed({}); }, [failure]);
  function goTo(index: number) {
    const next = Math.max(0, Math.min(photoCount - 1, index));
    scrollRef.current?.scrollTo({ x: next * slotWidth, animated: true });
    onIndexChange(next);
  }
  function handleScroll(event: NativeSyntheticEvent<NativeScrollEvent>) {
    onIndexChange(Math.round(event.nativeEvent.contentOffset.x / slotWidth));
  }
  return (
    <Modal visible={failure !== null} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={[styles.modalPanel, { maxHeight: Math.max(360, height - 48) }]}>
          {failure ? <>
            <Text style={styles.modalTitle}>Ảnh kiểm · {failure.taskCode} · Lần {failure.attemptNo}</Text>
            <View style={styles.modalDefect}>
              <Text style={styles.modalMeta}>Tiêu chí: {failure.criteria.map((item) => item.content).join('; ') || 'Chưa có'}</Text>
              <Text style={styles.modalMeta}>Mô tả lỗi: {failure.criteria.map((item) => item.defectDescription).filter(Boolean).join('; ') || 'Chưa có'}</Text>
            </View>
            <ScrollView ref={scrollRef} horizontal pagingEnabled showsHorizontalScrollIndicator={false} onMomentumScrollEnd={handleScroll} style={styles.photoScroller}>
              {failure.photos.map((photo, index) => (
                <View key={`${photo.fileKey}-${index}`} style={[styles.photoSlot, { width: slotWidth }]}>
                  {failed[photo.fileKey] ? <Text style={styles.photoFallback}>Không tải được ảnh kiểm.</Text> : <AuthImage
                    path={photo.url}
                    token={token}
                    channel="WEB"
                    resizeMode="contain"
                    style={styles.photoImage}
                    accessibilityLabel={`Ảnh kiểm ${index + 1} của ${failure.taskCode}`}
                    onError={() => setFailed((current) => ({ ...current, [photo.fileKey]: true }))}
                  />}
                </View>
              ))}
            </ScrollView>
            <View style={styles.modalImageMeta}>
              <Text style={styles.modalMeta}>Chụp {failure.photos[activeIndex] ? fmtDateTime(failure.photos[activeIndex]!.takenAt) : ''} · {failure.inspectorName} · QC</Text>
              {failure.photos.length > 1 ? <Text style={styles.modalMeta}>{activeIndex + 1}/{failure.photos.length}</Text> : null}
            </View>
            <View style={styles.modalFooter}>
              {photoCount > 1 ? <>
                <Pressable accessibilityRole="button" accessibilityLabel="Ảnh trước" disabled={activeIndex <= 0} accessibilityState={{ disabled: activeIndex <= 0 }} onPress={() => goTo(activeIndex - 1)} style={[styles.closeButton, activeIndex <= 0 && { opacity: 0.45 }]}><Text style={styles.closeButtonText}>‹ Ảnh trước</Text></Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel="Ảnh sau" disabled={activeIndex >= photoCount - 1} accessibilityState={{ disabled: activeIndex >= photoCount - 1 }} onPress={() => goTo(activeIndex + 1)} style={[styles.closeButton, activeIndex >= photoCount - 1 && { opacity: 0.45 }]}><Text style={styles.closeButtonText}>Ảnh sau ›</Text></Pressable>
              </> : null}
              <Pressable accessibilityRole="button" onPress={onClose} style={styles.closeButton}><Text style={styles.closeButtonText}>Đóng</Text></Pressable>
            </View>
          </> : null}
        </View>
      </View>
    </Modal>
  );
}

function currentVietnamWeek(): { from: string; to: string } {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
  const date = new Date(`${today}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  const from = date.toISOString().slice(0, 10);
  date.setUTCDate(date.getUTCDate() + 6);
  return { from, to: date.toISOString().slice(0, 10) };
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

function formatHours(value: number | null): string {
  return value === null ? 'Chưa có' : `${fmtNumber(value)} giờ`;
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
  filterLabel: { color: '#1A1A1A', fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  dateInput: { width: '100%', height: 36, paddingHorizontal: 12, borderWidth: 1, borderColor: '#D4D4D4', borderRadius: 8, backgroundColor: '#FFFFFF', color: '#1A1A1A', fontFamily: font.family, fontSize: 14, lineHeight: 20, outlineStyle: 'none' } as never,
  selectInput: { width: '100%', height: 36, minHeight: 36, borderRadius: 8, paddingHorizontal: 12 },
  metricGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  metricCard: { flexGrow: 1, flexBasis: 190, minWidth: 170, minHeight: 118, justifyContent: 'space-between', gap: 4, padding: 16, borderWidth: 1, borderColor: '#D4D4D4', borderRadius: 8, backgroundColor: '#FFFFFF' },
  metricLabel: { minHeight: 40, color: '#5C5C5C', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  metricValue: { color: '#1D4ED8', fontFamily: font.family, fontSize: 32, lineHeight: 40, fontWeight: '600' },
  metricDetail: { color: '#5C5C5C', fontFamily: font.family, fontSize: 12, lineHeight: 16 },
  metricFooter: { minHeight: 16, justifyContent: 'flex-end' },
  metricLink: { color: '#1D4ED8', fontFamily: font.family, fontSize: 12, lineHeight: 16, fontWeight: '600' },
  groupByField: { width: 200 },
  panel: { minWidth: 0, gap: 10, backgroundColor: '#FFFFFF' },
  sectionTitle: { color: '#1A1A1A', fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  tableText: { color: '#1A1A1A', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  linkText: { color: '#1D4ED8', fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  disabledLink: { opacity: 0.45 },
  footnote: { color: '#5C5C5C', fontFamily: font.family, fontSize: 12, lineHeight: 18 },
  loading: { minHeight: 120, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 },
  error: { color: '#991B1B', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  state: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  modalOverlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16, backgroundColor: 'rgba(0,0,0,0.45)' },
  modalPanel: { width: '100%', maxWidth: 640, padding: 24, borderRadius: 12, backgroundColor: '#FFFFFF', shadowColor: '#000000', shadowOpacity: 0.2, shadowRadius: 20, shadowOffset: { width: 0, height: 8 } },
  modalTitle: { marginBottom: 16, color: '#1A1A1A', fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '600' },
  modalDefect: { gap: 4, marginBottom: 12 },
  modalMeta: { color: '#5C5C5C', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  photoScroller: { flexGrow: 0, width: '100%', height: 360, backgroundColor: '#F3F4F6' },
  photoSlot: { height: 360, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F3F4F6' },
  photoImage: { width: '100%', height: '100%' },
  photoFallback: { color: '#5C5C5C', fontFamily: font.family, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  modalImageMeta: { minHeight: 36, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 8 },
  modalFooter: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 16 },
  closeButton: { minWidth: 84, height: 36, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14, borderWidth: 1, borderColor: '#D4D4D4', borderRadius: 8, backgroundColor: '#FFFFFF' },
  closeButtonText: { color: '#1A1A1A', fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
});
