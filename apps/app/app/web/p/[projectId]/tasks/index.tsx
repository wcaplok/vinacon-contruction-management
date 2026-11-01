// MH-W13 Theo dõi Công việc
import { useEffect, useMemo, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import {
  PROGRESS_STEP_LABEL,
  SCREENS,
  TASK_STATUS_LABEL,
  TASK_STATUSES,
  WARNING_LABEL,
  taskCardSchema,
  type TaskCardDto,
  type TaskStatus,
} from '@vinacon/shared';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { z } from 'zod';
import { useCmd, useQ } from '../../../../../src/api/hooks';
import { useSession } from '../../../../../src/session';
import { fmtDate, fmtDue, fmtQty } from '../../../../../src/format';
import { Button } from '../../../../../src/ui/Button';
import { ConfirmDialog } from '../../../../../src/ui/ConfirmDialog';
import { DataTable, type DataColumn } from '../../../../../src/ui/DataTable';
import { DateField } from '../../../../../src/ui/DateField';
import { SelectField, type SelectOption } from '../../../../../src/ui/SelectField';
import { TaskStatusChip } from '../../../../../src/ui/TaskStatusChip';
import { WarningChips } from '../../../../../src/ui/WarningChips';
import { color, font } from '../../../../../src/ui/theme';

export const SCREEN = SCREENS.find((screen) => screen.code === 'MH-W13')!;

const trackingSchema = z.object({ items: z.array(taskCardSchema), total: z.number() });
const structureSchema = z.object({
  sections: z.array(z.object({
    id: z.number(), code: z.string(), name: z.string(), isActive: z.boolean(),
    areas: z.array(z.object({ id: z.number(), code: z.string(), name: z.string(), isActive: z.boolean() })),
  })),
});
const workTypesSchema = z.array(z.object({ id: z.number(), code: z.string(), name: z.string(), isActive: z.boolean() }));
const crewsSchema = z.array(z.object({ crewId: z.number(), code: z.string(), name: z.string(), leftOn: z.string().nullable() }));
const detailSchema = z.object({
  id: z.number(), code: z.string(), name: z.string(), areaCode: z.string(), areaName: z.string(),
  workTypeCode: z.string(), workTypeName: z.string(), catalogVersionNo: z.number(),
    plannedStartDate: z.string(), effectiveDueDate: z.string(), dueDate: z.string(), suspendedDays: z.number(),
    plannedQuantity: z.number().nullable(), unit: z.string().nullable(),
  status: z.string(), everAssigned: z.boolean(),
  predecessors: z.array(z.object({ id: z.number(), code: z.string(), name: z.string(), status: z.string() })),
  allowedActions: z.array(z.object({ action: z.string(), label: z.string(), enabled: z.boolean(), disabledReason: z.string().nullable() })),
});

const warningFilters = ['DUE_SOON', 'OVERDUE', 'BLOCKING_ISSUE', 'ATTENTION'] as const;
type WarningFilter = (typeof warningFilters)[number];
type SearchParam = string | string[] | undefined;
type Filters = {
  sectionId: string;
  areaId: string;
  workTypeId: string;
  crewId: string;
  status: TaskStatus | '';
  warning: WarningFilter | '';
  from: string;
  to: string;
  q: string;
  myAreasOnly: boolean;
};

const initialFilters: Filters = {
  sectionId: '', areaId: '', workTypeId: '', crewId: '', status: '', warning: '', from: '', to: '', q: '', myAreasOnly: true,
};
const pageSize = 20;

export default function TaskTrackingScreen() {
  const {
    projectId: projectIdParam,
    sectionId: sectionIdParam,
    areaId: areaIdParam,
    workTypeId: workTypeIdParam,
    crewId: crewIdParam,
    status: statusParam,
    warning: warningParam,
    from: fromParam,
    to: toParam,
    q: queryParam,
      ids: idsParam,
  } = useLocalSearchParams<{
    projectId: string;
    sectionId?: SearchParam;
    areaId?: SearchParam;
    workTypeId?: SearchParam;
    crewId?: SearchParam;
    status?: SearchParam;
    warning?: SearchParam;
    from?: SearchParam;
    to?: SearchParam;
    q?: SearchParam;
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
  const [selectedTaskId, setSelectedTaskId] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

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
    ...(filters.from ? { from: filters.from } : {}),
    ...(filters.to ? { to: filters.to } : {}),
    ...(filters.q.trim() ? { q: filters.q.trim() } : {}),
      ...(firstParam(idsParam) ? { ids: firstParam(idsParam) } : {}),
      ...(canCoordinate ? { myAreasOnly: filters.myAreasOnly } : {}),
      }), [projectId, page, filters, canCoordinate, idsParam]);
  const trackingQuery = useQ('TASK_TRACKING', trackingParams, { enabled: projectId > 0 });
  const structureQuery = useQ('PROJECT_STRUCTURE', { projectId }, { enabled: projectId > 0 });
  const workTypesQuery = useQ('WORK_TYPES', { projectId }, { enabled: projectId > 0 });
  const crewsQuery = useQ('PROJECT_CREWS', { projectId }, { enabled: projectId > 0 });
  const detailQuery = useQ('TASK', { taskId: selectedTaskId ?? 0 }, { enabled: selectedTaskId !== null });
  const deleteTask = useCmd('TASK_DELETE', { invalidate: ['TASK_TRACKING', 'TASK'] });

  const tracking = trackingSchema.safeParse(trackingQuery.data);
  const structure = structureSchema.safeParse(structureQuery.data);
  const workTypes = workTypesSchema.safeParse(workTypesQuery.data);
  const crews = crewsSchema.safeParse(crewsQuery.data);
  const detail = detailSchema.safeParse(detailQuery.data);
  const rows = tracking.success ? tracking.data.items : [];
  const total = tracking.success ? tracking.data.total : 0;
  const sections = structure.success ? structure.data.sections : [];
  const selectedSection = sections.find((section) => String(section.id) === filters.sectionId);
  const areas = (selectedSection?.areas ?? sections.flatMap((section) => section.areas)).filter((area) => area.isActive);
  const workTypeRows = workTypes.success ? workTypes.data.filter((item) => item.isActive) : [];
  const crewRows = crews.success ? crews.data.filter((item) => item.leftOn === null) : [];
  const selectedDetail = detail.success ? detail.data : null;

  const sectionOptions: SelectOption[] = sections.filter((section) => section.isActive).map((section) => ({ value: String(section.id), label: `${section.code} ${section.name}` }));
  const areaOptions: SelectOption[] = areas.map((area) => ({ value: String(area.id), label: `${area.code} ${area.name}` }));
  const workTypeOptions: SelectOption[] = workTypeRows.map((item) => ({ value: String(item.id), label: `${item.code} ${item.name}` }));
  const crewOptions: SelectOption[] = crewRows.map((item) => ({ value: String(item.crewId), label: `${item.code} ${item.name}` }));
  const statusOptions: SelectOption[] = TASK_STATUSES.map((status) => ({ value: status, label: TASK_STATUS_LABEL[status] }));
  const warningOptions: SelectOption[] = warningFilters.map((warning) => ({ value: warning, label: WARNING_LABEL[warning] }));

  useEffect(() => {
    const sectionId = firstParam(sectionIdParam);
    const areaId = firstParam(areaIdParam);
    const workTypeId = firstParam(workTypeIdParam);
    const crewId = firstParam(crewIdParam);
    const status = firstParam(statusParam);
    const warning = firstParam(warningParam);
    const from = firstParam(fromParam);
    const to = firstParam(toParam);
    setFilters((current) => ({
      ...current,
      sectionId: positiveIdParam(sectionId),
      areaId: positiveIdParam(areaId),
      workTypeId: positiveIdParam(workTypeId),
      crewId: positiveIdParam(crewId),
      status: TASK_STATUSES.find((value) => value === status) ?? '',
      warning: warningFilters.find((value) => value === warning) ?? '',
      from: isoDateParam(from),
      to: isoDateParam(to),
      q: firstParam(queryParam) ?? '',
    }));
    setPage(1);
    setSelectedTaskId(null);
  }, [sectionIdParam, areaIdParam, workTypeIdParam, crewIdParam, statusParam, warningParam, fromParam, toParam, queryParam]);

  function updateFilter(key: keyof Filters, value: string | boolean) {
    setFilters((current) => ({ ...current, [key]: value }));
    setPage(1);
    setSelectedTaskId(null);
    setMessage(null);
  }

  function clearFilters() {
    setFilters({ ...initialFilters, myAreasOnly: canCoordinate });
    setPage(1);
    setSelectedTaskId(null);
  }

  const columns: DataColumn<TaskCardDto>[] = [
      { key: 'code', label: 'Mã', width: 80, render: (row) => <Text style={styles.cellStrong}>{row.code}</Text> },
      { key: 'name', label: 'Tên Công việc', width: 180, render: (row) => <Text numberOfLines={2} style={styles.cell}>{row.name}</Text> },
      { key: 'area', label: 'Khu vực', width: 80, render: (row) => <Text numberOfLines={2} style={styles.cell}>{row.areaCode} · {row.areaName}</Text> },
      { key: 'crew', label: 'Tổ', width: 130, render: (row) => <Text numberOfLines={2} style={styles.cell}>{row.crewName ?? 'Chưa phân tổ'}</Text> },
      { key: 'due', label: 'Hạn', width: 110, render: (row) => <Text style={styles.cell}>{fmtDue(row)}</Text> },
      { key: 'status', label: 'Trạng thái', width: 250, render: (row) => <TaskStatusChip status={row.status} /> },
      { key: 'progress', label: 'Tiến độ', width: 140, render: (row) => <Text style={styles.cell}>{row.progressStep ? PROGRESS_STEP_LABEL[row.progressStep] : 'Chưa cập nhật'}{row.plannedQuantity !== null && row.unit ? ` · ${fmtQty(row.cumulativeQuantity, row.plannedQuantity, row.unit)}` : ''}</Text> },
      { key: 'warning', label: 'Cảnh báo', width: 182, render: (row) => <WarningChips warnings={row.warnings} webLayout /> },
  ];

  async function removeTask() {
    if (selectedTaskId === null) return;
    try {
      await deleteTask.mutateAsync({ taskId: selectedTaskId });
      setConfirmDelete(false);
      setSelectedTaskId(null);
      setMessage('Đã xóa Công việc.');
    } catch (error) {
      setConfirmDelete(false);
      setMessage(error instanceof Error ? error.message : 'Không thể xóa Công việc.');
    }
  }

  function openAction(action: string) {
    if (!selectedDetail) return;
    if (action === 'ASSIGN') router.push(`/web/p/${projectId}/assign?taskId=${selectedDetail.id}` as never);
    if (action === 'EDIT_DRAFT') router.push(`/web/p/${projectId}/tasks/edit?taskId=${selectedDetail.id}` as never);
    if (action === 'SET_PREDECESSORS') router.push(`/web/p/${projectId}/tasks/edit?taskId=${selectedDetail.id}&mode=predecessors` as never);
    if (action === 'CLONE') router.push(`/web/p/${projectId}/tasks/edit?taskId=${selectedDetail.id}&mode=clone` as never);
    if (action === 'DELETE') setConfirmDelete(true);
    if (action === 'REVOKE') router.push(`/web/p/${projectId}/tasks/${selectedDetail.id}` as never);
      if (action === 'WRITE_LOG') router.push(`/web/p/${projectId}/tasks/${selectedDetail.id}` as never);
    if (action === 'REVIEW_DECIDE') router.push(`/web/p/${projectId}/review-requests?taskId=${selectedDetail.id}` as never);
  }

    const hasFilters = Boolean(filters.sectionId || filters.areaId || filters.workTypeId || filters.crewId || filters.status || filters.warning || filters.from || filters.to || filters.q.trim() || firstParam(idsParam));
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
        <View style={styles.filterPanel}>
        <View style={[styles.filterRow, narrow && styles.filterRowNarrow]}>
          <SelectField label="Hạng mục" value={filters.sectionId} options={sectionOptions} placeholder="Tất cả hạng mục" onChange={(value) => {
            setFilters((current) => ({ ...current, sectionId: value, areaId: '' })); setPage(1); setSelectedTaskId(null);
          }} style={styles.filterControl} />
            <SelectField label="Khu vực" value={filters.areaId} options={areaOptions} placeholder={canCoordinate ? 'Khu vực phụ trách' : 'Tất cả khu vực'} onChange={(value) => updateFilter('areaId', value)} style={styles.filterControl} />
          <SelectField label="Loại công việc" value={filters.workTypeId} options={workTypeOptions} placeholder="Tất cả loại" onChange={(value) => updateFilter('workTypeId', value)} style={styles.filterControl} />
          <SelectField label="Trạng thái" value={filters.status} options={statusOptions} placeholder="Tất cả trạng thái" onChange={(value) => updateFilter('status', value as TaskStatus | '')} style={styles.filterControl} />
          <SelectField label="Tổ" value={filters.crewId} options={crewOptions} placeholder="Tất cả Tổ" onChange={(value) => updateFilter('crewId', value)} style={styles.filterControl} />
        </View>
        <View style={[styles.filterRow, narrow && styles.filterRowNarrow]}>
          <SelectField label="Cảnh báo" value={filters.warning} options={warningOptions} placeholder="Tất cả cảnh báo" onChange={(value) => updateFilter('warning', value as WarningFilter | '')} style={styles.filterControl} />
          <DateField label="Từ ngày" value={filters.from} onChangeText={(value) => updateFilter('from', value)} style={styles.dateControl} />
          <DateField label="Đến ngày" value={filters.to} onChangeText={(value) => updateFilter('to', value)} style={styles.dateControl} />
          <View style={styles.searchGroup}>
            <Text style={styles.filterLabel}>Tìm</Text>
            <TextInput accessibilityLabel="Tìm theo mã hoặc tên Công việc" value={filters.q} onChangeText={(value) => updateFilter('q', value)} placeholder="Mã hoặc tên" style={styles.searchInput} />
          </View>
          <Button kind="secondary" size="compact" label="Xóa lọc" onPress={clearFilters} />
        </View>
      </View>

      {trackingQuery.isLoading ? <Text style={styles.muted}>Đang tải danh sách Công việc…</Text> : null}
      {!trackingQuery.isLoading && rows.length === 0 && canCoordinate && isActiveProject ? (
        <View style={styles.emptyState}>
          <Text style={styles.emptyTitle}>{hasFilters ? 'Chưa có Công việc phù hợp với bộ lọc.' : 'Dự án chưa có Công việc nào.'}</Text>
          <Button size="compact" label="Lập Công việc" onPress={() => router.push(`/web/p/${projectId}/tasks/edit` as never)} />
        </View>
      ) : null}

      <View style={[styles.resultsLayout, narrow && styles.resultsLayoutNarrow]}>
        <View style={styles.tablePanel}>
          {rows.length > 0 ? (
            <DataTable
              columns={columns}
              rows={rows}
              tableWidth={1152}
              getRowKey={(row) => row.id}
              onRowPress={(row) => setSelectedTaskId((current) => current === row.id ? null : row.id)}
              getRowBackgroundColor={(row) => row.id === selectedTaskId ? '#EFF6FF' : undefined}
            />
          ) : null}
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

        {selectedTaskId !== null ? (
          <View style={[styles.detailPanel, narrow && styles.detailPanelNarrow]}>
            {detailQuery.isLoading ? <Text style={styles.muted}>Đang tải thông tin Công việc…</Text> : null}
            {detailQuery.error ? <Text accessibilityRole="alert" style={styles.error}>{detailQuery.error instanceof Error ? detailQuery.error.message : 'Không tải được thông tin Công việc.'}</Text> : null}
            {selectedDetail ? (
              <>
                <View style={styles.detailHeading}>
                  <Text style={styles.detailTitle}>Thông tin Công việc</Text>
                  <Pressable accessibilityRole="button" accessibilityLabel="Đóng chi tiết" onPress={() => setSelectedTaskId(null)}><Text style={styles.closeText}>×</Text></Pressable>
                </View>
                  <Button kind="secondary" size="compact" label="Xem chi tiết đầy đủ" onPress={() => router.push(`/web/p/${projectId}/tasks/${selectedDetail.id}` as never)} />
                <Text style={styles.detailCode}>{selectedDetail.code} · {selectedDetail.name}</Text>
                <Text style={styles.detailLine}>Khu vực: {selectedDetail.areaCode} · {selectedDetail.areaName}</Text>
                <Text style={styles.detailLine}>Loại công việc: {selectedDetail.workTypeCode} · {selectedDetail.workTypeName} · Danh mục v{selectedDetail.catalogVersionNo}</Text>
                  <Text style={styles.detailLine}>Ngày bắt đầu: {fmtDate(selectedDetail.plannedStartDate)} · {fmtDue(selectedDetail)}</Text>
                <Text style={styles.detailLine}>Khối lượng: {selectedDetail.plannedQuantity === null ? 'Chưa khai báo' : `${selectedDetail.plannedQuantity.toString().replace('.', ',')} ${selectedDetail.unit ?? ''}`}</Text>
                  <View style={styles.predecessorDetail}>
                    <Text style={styles.detailLine}>Việc tiền nhiệm</Text>
                    {selectedDetail.predecessors.length === 0 ? <Text style={styles.detailLine}>Chưa khai báo</Text> : null}
                    {selectedDetail.predecessors.map((item) => (
                      <View key={item.id} style={[styles.predecessorDetailItem, item.status === 'CANCELLED' && styles.predecessorCancelled]}>
                        <Text style={styles.predecessorDetailName}>{item.code} · {item.name}</Text>
                        <TaskStatusChip status={item.status as TaskStatus} />
                        {item.status === 'CANCELLED' ? <Text style={styles.cancelledNotice}>Đã hủy – cần khai báo lại</Text> : null}
                      </View>
                    ))}
                  </View>
                {selectedDetail.allowedActions.length > 0 ? (
                  <View style={styles.detailActions}>
                    {selectedDetail.allowedActions.map((action) => (
                      <Button key={action.action} kind={action.action === 'DELETE' ? 'secondary' : 'primary'} size="compact" label={action.label} disabled={!action.enabled} onPress={() => openAction(action.action)} />
                    ))}
                  </View>
                ) : null}
              </>
            ) : null}
          </View>
        ) : null}
      </View>

      <ConfirmDialog
        visible={confirmDelete}
        title={`Xóa Công việc ${selectedDetail?.code ?? ''}?`}
        message="Chỉ xóa được Công việc Chưa phân tổ chưa từng giao. Công việc đã từng giao sẽ được giữ nguyên."
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => void removeTask()}
      />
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
  filterControl: { width: 200, minWidth: 160, minHeight: 36, height: 36 },
  dateControl: { width: 200, minWidth: 150 },
  searchGroup: { width: 200, gap: 6 },
  filterLabel: { color: color.text, fontFamily: font.family, fontSize: 12, lineHeight: 16, fontWeight: '600' },
  searchInput: { height: 36, borderWidth: 1, borderColor: color.border, borderRadius: 8, paddingHorizontal: 10, color: color.text, fontFamily: font.family, fontSize: 14, outlineWidth: 0 },
  resultsLayout: { flexDirection: 'row', alignItems: 'flex-start', gap: 16 },
  resultsLayoutNarrow: { flexDirection: 'column' },
  tablePanel: { flex: 1, minWidth: 0, gap: 12 },
  cell: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  cellStrong: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  pagination: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: 16, paddingVertical: 8 },
  pageSummary: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  pageControls: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  pageControlText: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  pageControlDisabled: { color: '#A3A3A3' },
  pageNumber: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  detailPanel: { width: 320, gap: 10, padding: 16, borderWidth: 1, borderColor: color.border, borderRadius: 8, backgroundColor: '#FFFFFF' },
  detailPanelNarrow: { width: '100%' },
  detailHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  detailTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '700' },
  closeText: { color: color.textMuted, fontSize: 24, lineHeight: 24 },
  detailCode: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  detailLine: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 19 },
    predecessorDetail: { gap: 6 },
    predecessorDetailItem: { alignItems: 'flex-start', gap: 4, padding: 8, borderWidth: 1, borderColor: color.border, borderRadius: 8 },
    predecessorCancelled: { borderColor: '#DC2626', backgroundColor: '#FEF2F2' },
    predecessorDetailName: { color: color.text, fontFamily: font.family, fontSize: 13, lineHeight: 18, fontWeight: '600' },
    cancelledNotice: { color: '#991B1B', fontFamily: font.family, fontSize: 12, lineHeight: 16, fontWeight: '600' },
  detailActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 8 },
  emptyState: { minHeight: 112, alignItems: 'center', justifyContent: 'center', gap: 12, borderWidth: 1, borderStyle: 'dashed', borderColor: color.border, borderRadius: 8, backgroundColor: '#FFFFFF' },
  emptyTitle: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  muted: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  message: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  error: { color: '#991B1B', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  notice: { padding: 12, color: '#92400E', backgroundColor: '#FEF3C7', borderRadius: 8, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
});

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
