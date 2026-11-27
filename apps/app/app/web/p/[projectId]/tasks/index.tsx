// MH-W13 Theo dõi Công việc
import { useEffect, useMemo, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import {
  PROCESSED_TASK_STATUSES,
  SCREENS,
  TASK_STATUS_LABEL,
  TASK_STATUSES,
  TASK_TRACKING_REASON_FILTERS,
  TASK_TRACKING_REASON_FILTER_LABEL,
  listViewCountsSchema,
  WARNING_LABEL,
  taskCardSchema,
  type TaskCardDto,
  type TaskStatus,
  type TaskTrackingReasonFilter,
} from '@vinacon/shared';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { z } from 'zod';
import { useQ } from '../../../../../src/api/hooks';
import { useSession } from '../../../../../src/session';
import { fmtDate, fmtDue, fmtNumber } from '../../../../../src/format';
import { formatTaskHealthReason } from '../../../../../src/task-health';
import { Button } from '../../../../../src/ui/Button';
import { DataTable, type DataColumn } from '../../../../../src/ui/DataTable';
import { DateField } from '../../../../../src/ui/DateField';
import { SelectField, type SelectOption } from '../../../../../src/ui/SelectField';
import { TaskStatusChip } from '../../../../../src/ui/TaskStatusChip';
import { WarningChips } from '../../../../../src/ui/WarningChips';
import { TaskProgress } from '../../../../../src/ui/TaskProgress';
import { RetainedListTabs, ProcessedTaskSearchHint } from '../../../../../src/ui/RetainedListTabs';
import { useRetainedListView } from '../../../../../src/api/use-retained-list-view';
import { useBrowserTaskSort } from '../../../../../src/ui/use-browser-task-sort';
import { color, font } from '../../../../../src/ui/theme';

export const SCREEN = SCREENS.find((screen) => screen.code === 'MH-W13')!;

const trackingSchema = z.object({ items: z.array(taskCardSchema), total: z.number(), viewCounts: listViewCountsSchema });
const structureSchema = z.object({
  sections: z.array(z.object({
    id: z.number(), code: z.string(), name: z.string(), isActive: z.boolean(),
    areas: z.array(z.object({ id: z.number(), code: z.string(), name: z.string(), isActive: z.boolean() })),
  })),
});
const workTypesSchema = z.array(z.object({ id: z.number(), code: z.string(), name: z.string(), isActive: z.boolean() }));
const crewsSchema = z.array(z.object({ crewId: z.number(), code: z.string(), name: z.string(), leftOn: z.string().nullable() }));
const warningFilters = ['DUE_SOON', 'OVERDUE', 'BEHIND', 'BLOCKING_ISSUE', 'ATTENTION'] as const;
type WarningFilter = (typeof warningFilters)[number];
type SearchParam = string | string[] | undefined;
type Filters = {
  sectionId: string;
  areaId: string;
  workTypeId: string;
  crewId: string;
  status: TaskStatus | '';
  warning: WarningFilter | '';
  reason: TaskTrackingReasonFilter | '';
  from: string;
  to: string;
  q: string;
  myAreasOnly: boolean;
};

const initialFilters: Filters = {
  sectionId: '', areaId: '', workTypeId: '', crewId: '', status: '', warning: '', reason: '', from: '', to: '', q: '', myAreasOnly: true,
};
const pageSize = 20;
const assignedAreasOption = { value: 'ASSIGNED_AREAS', label: 'Khu vực phụ trách' };

export default function TaskTrackingScreen() {
  const {
    projectId: projectIdParam,
    sectionId: sectionIdParam,
    areaId: areaIdParam,
    workTypeId: workTypeIdParam,
    crewId: crewIdParam,
    status: statusParam,
    warning: warningParam,
    reason: reasonParam,
    from: fromParam,
    to: toParam,
    q: queryParam,
    myAreasOnly: myAreasOnlyParam,
      ids: idsParam,
  } = useLocalSearchParams<{
    projectId: string;
    sectionId?: SearchParam;
    areaId?: SearchParam;
    workTypeId?: SearchParam;
    crewId?: SearchParam;
    status?: SearchParam;
    warning?: SearchParam;
    reason?: SearchParam;
    from?: SearchParam;
    to?: SearchParam;
    q?: SearchParam;
    myAreasOnly?: SearchParam;
      ids?: SearchParam;
  }>();
  const projectId = Number(projectIdParam);
  const { width } = useWindowDimensions();
  const narrow = width < 900;
  const { me } = useSession();
  const project = me?.projects.find((item) => item.id === projectId);
  const canCoordinate = Boolean(project?.roles.includes('COORDINATOR')) && me?.channel === 'WEB';
  const isActiveProject = project?.status === 'ACTIVE';
  const [filters, setFilters] = useState<Filters>(initialFilters);
  const [page, setPage] = useState(1);
  const [message, setMessage] = useState<string | null>(null);
  const [view, setView] = useRetainedListView(`vinacon:list-view:task-tracking:${projectId}:${me?.accountId ?? 0}`);
  const [sort, setSort] = useBrowserTaskSort(`vinacon:task-sort:${projectId}:${me?.accountId ?? 0}`);

  const trackingParams = useMemo(() => ({
    projectId,
    page,
    pageSize,
    ...(filters.sectionId ? { sectionId: Number(filters.sectionId) } : {}),
    ...(filters.areaId ? { areaId: Number(filters.areaId) } : {}),
    ...(filters.workTypeId ? { workTypeId: Number(filters.workTypeId) } : {}),
    ...(filters.crewId ? { crewId: Number(filters.crewId) } : {}),
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.warning ? { warning: filters.warning } : {}),
    ...(filters.reason ? { reason: filters.reason } : {}),
    ...(filters.from ? { from: filters.from } : {}),
    ...(filters.to ? { to: filters.to } : {}),
    ...(filters.q.trim() ? { q: filters.q.trim() } : {}),
    ...(firstParam(idsParam) ? { ids: firstParam(idsParam) } : {}),
    ...(canCoordinate ? { myAreasOnly: filters.myAreasOnly } : {}),
    view,
    ...(sort ? { sortBy: sortField(sort.key), sortDirection: sort.direction === 'ascending' ? 'asc' as const : 'desc' as const } : {}),
  }), [projectId, page, filters, canCoordinate, idsParam, view, sort]);
  const trackingQuery = useQ('TASK_TRACKING', trackingParams, { enabled: projectId > 0 });
  const structureQuery = useQ('PROJECT_STRUCTURE', { projectId }, { enabled: projectId > 0 });
  const workTypesQuery = useQ('WORK_TYPES', { projectId }, { enabled: projectId > 0 });
  const crewsQuery = useQ('PROJECT_CREWS', { projectId }, { enabled: projectId > 0 });

  const tracking = trackingSchema.safeParse(trackingQuery.data);
  const structure = structureSchema.safeParse(structureQuery.data);
  const workTypes = workTypesSchema.safeParse(workTypesQuery.data);
  const crews = crewsSchema.safeParse(crewsQuery.data);
  const rows = tracking.success ? tracking.data.items : [];
  const total = tracking.success ? tracking.data.total : 0;
  const viewCounts = tracking.success ? tracking.data.viewCounts : { open: 0, processed: 0, total: 0 };
  const sections = structure.success ? structure.data.sections : [];
  const selectedSection = sections.find((section) => String(section.id) === filters.sectionId);
  const areas = (selectedSection?.areas ?? sections.flatMap((section) => section.areas)).filter((area) => area.isActive);
  const workTypeRows = workTypes.success ? workTypes.data.filter((item) => item.isActive) : [];
  const crewRows = crews.success ? crews.data.filter((item) => item.leftOn === null) : [];

  const sectionOptions: SelectOption[] = [
    { value: '', label: 'Tất cả hạng mục' },
    ...sections.filter((section) => section.isActive).map((section) => ({ value: String(section.id), label: `${section.code} ${section.name}` })),
  ];
  const areaOptions: SelectOption[] = [
    { value: '', label: 'Tất cả khu vực' },
    ...(canCoordinate ? [assignedAreasOption] : []),
    ...areas.map((area) => ({ value: String(area.id), label: `${area.code} ${area.name}` })),
  ];
  const selectedAreaValue = filters.areaId || (canCoordinate && filters.myAreasOnly ? assignedAreasOption.value : '');
  const workTypeOptions: SelectOption[] = [
    { value: '', label: 'Tất cả loại' },
    ...workTypeRows.map((item) => ({ value: String(item.id), label: `${item.code} ${item.name}` })),
  ];
  const crewOptions: SelectOption[] = [
    { value: '', label: 'Tất cả Tổ' },
    ...crewRows.map((item) => ({ value: String(item.crewId), label: `${item.code} ${item.name}` })),
  ];
  const statusOptions: SelectOption[] = [
    { value: '', label: 'Tất cả trạng thái' },
    ...TASK_STATUSES.map((status) => ({ value: status, label: TASK_STATUS_LABEL[status] })),
  ];
  const warningOptions: SelectOption[] = [
    { value: '', label: 'Tất cả cảnh báo' },
    ...warningFilters.map((warning) => ({ value: warning, label: WARNING_LABEL[warning] })),
  ];
  const reasonOptions: SelectOption[] = [
    { value: '', label: 'Tất cả lý do' },
    ...TASK_TRACKING_REASON_FILTERS.map((reason) => ({ value: reason, label: TASK_TRACKING_REASON_FILTER_LABEL[reason] })),
  ];

  useEffect(() => {
    const sectionId = firstParam(sectionIdParam);
    const areaId = positiveIdParam(firstParam(areaIdParam));
    const workTypeId = firstParam(workTypeIdParam);
    const crewId = firstParam(crewIdParam);
    const status = firstParam(statusParam);
    const warning = firstParam(warningParam);
    const reason = firstParam(reasonParam);
    const from = firstParam(fromParam);
    const to = firstParam(toParam);
    const myAreasOnly = firstParam(myAreasOnlyParam);
    setFilters({
      ...initialFilters,
      sectionId: positiveIdParam(sectionId),
      areaId,
      myAreasOnly: myAreasOnly === 'false' ? false : myAreasOnly === 'true' ? true : !areaId,
      workTypeId: positiveIdParam(workTypeId),
      crewId: positiveIdParam(crewId),
      status: TASK_STATUSES.find((value) => value === status) ?? '',
      warning: warningFilters.find((value) => value === warning) ?? '',
      reason: TASK_TRACKING_REASON_FILTERS.find((value) => value === reason) ?? '',
      from: isoDateParam(from),
      to: isoDateParam(to),
      q: firstParam(queryParam) ?? '',
    });
    setPage(1);
  }, [projectId, sectionIdParam, areaIdParam, workTypeIdParam, crewIdParam, statusParam, warningParam, reasonParam, fromParam, toParam, queryParam, myAreasOnlyParam]);

  function updateFilter(key: keyof Filters, value: string | boolean) {
    clearDrilldownFilter();
    setFilters((current) => ({ ...current, [key]: value }));
    setPage(1);
    setMessage(null);
  }

  function clearFilters() {
    clearDrilldownFilter();
    setFilters({ ...initialFilters, myAreasOnly: canCoordinate });
    setPage(1);
  }

  function changeArea(value: string) {
    clearDrilldownFilter();
    const assignedOnly = value === assignedAreasOption.value;
    setFilters((current) => ({ ...current, areaId: assignedOnly ? '' : value, myAreasOnly: assignedOnly }));
    setPage(1);
    setMessage(null);
  }

  function clearDrilldownFilter() {
    if (firstParam(idsParam)) router.setParams({ ids: undefined });
  }

  const columns: DataColumn<TaskCardDto>[] = [
    { key: 'code', label: 'Mã', width: 80, sortValue: (row) => row.code, render: (row) => <Text style={styles.cellStrong}>{row.code}</Text> },
    { key: 'name', label: 'Tên Công việc', width: 180, sortValue: (row) => row.name, render: (row) => <Text numberOfLines={2} style={styles.cell}>{row.name}</Text> },
    { key: 'area', label: 'Khu vực', width: 90, sortValue: (row) => row.areaCode, render: (row) => <Text numberOfLines={2} style={styles.cell}>{row.areaCode} · {row.areaName}</Text> },
    { key: 'crew', label: 'Tổ', width: 130, sortValue: (row) => row.crewName, render: (row) => <Text numberOfLines={2} style={styles.cell}>{row.crewName ?? 'Chưa phân tổ'}</Text> },
    { key: 'status', label: 'Trạng thái', width: 250, sortValue: (row) => TASK_STATUSES.indexOf(row.status), render: (row) => <TaskStatusChip status={row.status} /> },
    { key: 'startDate', label: 'Ngày bắt đầu', width: 110, sortValue: (row) => row.plannedStartDate, render: (row) => <Text style={styles.cell}>{fmtDate(row.plannedStartDate)}</Text> },
    { key: 'due', label: 'Hạn', width: 110, sortValue: (row) => row.effectiveDueDate, render: (row) => <Text style={styles.cell}>{fmtDue(row)}</Text> },
    { key: 'progress', label: 'Tiến độ', width: 240, render: (row) => <TaskProgress actualPercent={row.actualPercent ?? row.health?.actualPercent ?? null} plannedPercent={row.plannedPercent ?? row.health?.plannedPercent ?? null} progressLabel={row.progressLabel ?? row.health?.progressLabel} cumulativeQuantity={row.cumulativeQuantity} plannedQuantity={row.plannedQuantity} unit={row.unit} /> },
    {
      key: 'warning', label: 'Cảnh báo và lý do', width: 280,
      render: (row) => {
        const reason = formatTaskHealthReason({
          actualPercent: row.actualPercent ?? row.health?.actualPercent ?? null,
          plannedPercent: row.plannedPercent ?? row.health?.plannedPercent ?? null,
          progressLabel: row.progressLabel ?? row.health?.progressLabel ?? 'ON_TRACK',
          reason: row.reason,
          otherReasons: row.otherReasons,
        });
        return <View style={styles.warningCell}>
          <WarningChips warnings={row.warnings} progressLabel={row.progressLabel ?? row.health?.progressLabel} lateStart={row.lateStart ?? row.health?.lateStart} webLayout />
          {reason ? <Text numberOfLines={2} style={styles.reasonText}>{reason}</Text> : null}
          {row.otherReasons && row.otherReasons.length > 0 ? <Text style={styles.otherReasons}>+{fmtNumber(row.otherReasons.length)} lý do khác</Text> : null}
        </View>;
      },
    },
  ];

  const hasFilters = Boolean(filters.sectionId || filters.areaId || filters.workTypeId || filters.crewId || filters.status || filters.warning || filters.reason || filters.from || filters.to || filters.q.trim() || firstParam(idsParam));
  const error = trackingQuery.error ?? structureQuery.error ?? workTypesQuery.error ?? crewsQuery.error;

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={[styles.heading, narrow && styles.headingNarrow]}>
        <Text style={styles.title}>{SCREEN.name}</Text>
        {canCoordinate ? (
          <View style={[styles.headingButtons, narrow && styles.headingButtonsNarrow]}>
            <Button size="compact" label="Lập Công việc" disabled={!isActiveProject} onPress={() => router.push(`/web/p/${projectId}/tasks/edit` as never)} />
          </View>
        ) : null}
      </View>

      {!isActiveProject && canCoordinate ? <Text style={styles.notice}>Dự án chưa ở trạng thái Đang thực hiện; chỉ có thể tra cứu Công việc.</Text> : null}
      {message ? <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text> : null}
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error instanceof Error ? error.message : 'Không tải được dữ liệu theo dõi Công việc.'}</Text> : null}

      {firstParam(idsParam) ? <View style={styles.drilldownNotice}>
          <Text style={styles.drilldownText}>Danh sách mở từ số liệu tổng quan.</Text>
          <Pressable accessibilityRole="button" onPress={() => router.replace(`/web/p/${projectId}/tasks` as never)}><Text style={styles.drilldownLink}>Bỏ lọc số liệu</Text></Pressable>
        </View> : null}
      <RetainedListTabs value={view} counts={viewCounts} onChange={(next) => { setView(next); setPage(1); }} taskLabels />
      {view === 'OPEN' ? <ProcessedTaskSearchHint query={filters.q} counts={viewCounts} onView={() => { setView('PROCESSED'); setPage(1); }} /> : null}
      <View style={styles.filterPanel}>
        <View style={[styles.filterRow, narrow && styles.filterRowNarrow]}>
          <SelectField label="Hạng mục" value={filters.sectionId} options={sectionOptions} allOptionValue="" onChange={(value) => {
            clearDrilldownFilter();
            setFilters((current) => ({ ...current, sectionId: value, areaId: '' })); setPage(1);
          }} style={[styles.filterControl, narrow && styles.filterControlNarrow]} />
          <SelectField label="Khu vực" value={selectedAreaValue} options={areaOptions} allOptionValue="" onChange={changeArea} style={[styles.filterControl, narrow && styles.filterControlNarrow]} />
          <SelectField label="Loại công việc" value={filters.workTypeId} options={workTypeOptions} allOptionValue="" onChange={(value) => updateFilter('workTypeId', value)} style={[styles.filterControl, narrow && styles.filterControlNarrow]} />
          <SelectField label="Trạng thái" value={filters.status} options={statusOptions} allOptionValue="" onChange={(value) => updateFilter('status', value as TaskStatus | '')} style={[styles.filterControl, narrow && styles.filterControlNarrow]} />
          <SelectField label="Tổ" value={filters.crewId} options={crewOptions} allOptionValue="" onChange={(value) => updateFilter('crewId', value)} style={[styles.filterControl, narrow && styles.filterControlNarrow]} />
        </View>
        <View style={[styles.filterRow, narrow && styles.filterRowNarrow]}>
          <SelectField label="Cảnh báo" value={filters.warning} options={warningOptions} allOptionValue="" onChange={(value) => updateFilter('warning', value as WarningFilter | '')} style={[styles.filterControl, narrow && styles.filterControlNarrow]} />
          <SelectField label="Lý do" value={filters.reason} options={reasonOptions} allOptionValue="" onChange={(value) => updateFilter('reason', value as TaskTrackingReasonFilter | '')} style={[styles.filterControl, narrow && styles.filterControlNarrow]} />
          <DateField label="Từ ngày" value={filters.from} onChangeText={(value) => updateFilter('from', value)} size="compact" style={[styles.dateControl, narrow && styles.dateControlNarrow]} />
          <DateField label="Đến ngày" value={filters.to} onChangeText={(value) => updateFilter('to', value)} size="compact" style={[styles.dateControl, narrow && styles.dateControlNarrow]} />
          <View style={[styles.searchGroup, narrow && styles.searchGroupNarrow]}>
            <Text style={styles.filterLabel}>Tìm</Text>
            <TextInput accessibilityLabel="Tìm theo mã hoặc tên Công việc" value={filters.q} onChangeText={(value) => updateFilter('q', value)} placeholder="Mã hoặc tên" style={styles.searchInput} />
          </View>
          <Button kind="secondary" size="compact" label="Xóa lọc" style={styles.clearFiltersButton} onPress={clearFilters} />
          {sort ? <Button kind="secondary" size="compact" label="Về mặc định" style={styles.clearFiltersButton} onPress={() => { setSort(null); setPage(1); }} /> : null}
      </View>
    </View>

      <View style={styles.tablePanel}>
        <DataTable
            columns={columns}
            rows={rows}
            sorting={{ value: sort, onChange: (next) => { setSort(next); setPage(1); } }}
            serverSorted
            tableWidth={1470}
            getRowKey={(row) => row.id}
            getRowOpacity={(row) => PROCESSED_TASK_STATUSES.some((status) => status === row.status) ? 0.55 : 1}
            onRowPress={(row) => router.push(`/web/p/${projectId}/tasks/${row.id}` as never)}
            emptyLabel={trackingQuery.isLoading ? 'Đang tải danh sách Công việc…'
              : hasFilters ? 'Chưa có Công việc phù hợp với bộ lọc.' : 'Dự án chưa có Công việc nào.'}
        />
        <View style={styles.pagination}>
            <Text style={styles.pageSummary}>{total === 0 ? '0 trên 0' : `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, total)} trên ${total}`}</Text>
            <View style={styles.pageControls}>
              <Pressable accessibilityRole="button" accessibilityState={{ disabled: page <= 1 }} disabled={page <= 1} onPress={() => setPage((current) => Math.max(1, current - 1))}>
                <Text style={[styles.pageControlText, page <= 1 && styles.pageControlDisabled]}>‹ Trước</Text>
              </Pressable>
              <Text style={styles.pageNumber}>Trang {page}</Text>
              <Pressable accessibilityRole="button" accessibilityState={{ disabled: page >= Math.ceil(total / pageSize) }} disabled={page >= Math.ceil(total / pageSize)} onPress={() => setPage((current) => current + 1)}>
                <Text style={[styles.pageControlText, page >= Math.ceil(total / pageSize) && styles.pageControlDisabled]}>Sau ›</Text>
              </Pressable>
            </View>
        </View>
      </View>

    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, gap: 16, backgroundColor: color.bg },
  heading: { minHeight: 36, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16 },
  headingNarrow: { alignItems: 'flex-start', flexDirection: 'column' },
  headingButtons: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headingButtonsNarrow: { width: '100%', flexWrap: 'wrap' },
  title: { color: color.text, fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '600' },
  filterPanel: { gap: 12 },
    drilldownNotice: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: 12, borderRadius: 8, backgroundColor: '#EFF6FF' },
    drilldownText: { color: color.text, fontFamily: font.family, fontSize: 13, lineHeight: 18 },
    drilldownLink: { color: '#1D4ED8', fontFamily: font.family, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  filterRow: { flexDirection: 'row', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 },
  filterRowNarrow: { flexDirection: 'column', alignItems: 'stretch' },
  clearFiltersButton: { alignSelf: 'flex-end' },
  filterControl: { width: 200, minHeight: 36, height: 36 },
  filterControlNarrow: { width: '100%', maxWidth: '100%' },
  dateControl: { width: 200, minWidth: 0 },
  dateControlNarrow: { width: '100%', maxWidth: '100%' },
  searchGroup: { width: 200, gap: 6 },
  searchGroupNarrow: { width: '100%', maxWidth: '100%' },
  filterLabel: { color: color.text, fontFamily: font.family, fontSize: 12, lineHeight: 16, fontWeight: '600' },
  searchInput: { height: 36, borderWidth: 1, borderColor: color.border, borderRadius: 8, paddingHorizontal: 10, color: color.text, fontFamily: font.family, fontSize: 14, outlineWidth: 0 },
  tablePanel: { flex: 1, minWidth: 0, gap: 12 },
  cell: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  cellStrong: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  warningCell: { alignItems: 'flex-start', gap: 4 },
  reasonText: { color: color.textMuted, fontFamily: font.family, fontSize: 12, lineHeight: 16 },
  otherReasons: { color: color.textMuted, fontFamily: font.family, fontSize: 12, lineHeight: 16 },
  pagination: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: 16, paddingVertical: 8 },
  pageSummary: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  pageControls: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  pageControlText: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  pageControlDisabled: { color: '#A3A3A3' },
  pageNumber: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  message: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  error: { color: '#991B1B', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  notice: { padding: 12, color: '#92400E', backgroundColor: '#FEF3C7', borderRadius: 8, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
});

function sortField(key: string): 'CODE' | 'NAME' | 'AREA' | 'CREW' | 'STATUS' | 'START_DATE' | 'DUE_DATE' {
  switch (key) {
    case 'code': return 'CODE';
    case 'name': return 'NAME';
    case 'area': return 'AREA';
    case 'crew': return 'CREW';
    case 'status': return 'STATUS';
    case 'startDate': return 'START_DATE';
    default: return 'DUE_DATE';
  }
}

function firstParam(value: SearchParam): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function positiveIdParam(value: string | undefined): string {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? String(parsed) : '';
}

function isoDateParam(value: string | undefined): string {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : '';
}
