// MH-W20 Hàng chờ kiểm trên Web
import { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import {
  CONCLUSION_LABEL,
  INSPECTION_REQUEST_TYPE_LABEL,
  INSPECTION_REQUEST_STATUS_LABEL,
  INSPECTION_QUEUE_STATUS,
  INSPECTION_QUEUE_PROCESSED_STATUSES,
  INSPECTION_REQUEST_TYPES,
  SCREENS,
  WARNING_LABEL,
  inspectionQueueRowSchema,
} from '@vinacon/shared';
import { z } from 'zod';
import { useQ } from '../../../../src/api/hooks';
import { useRetainedListView } from '../../../../src/api/use-retained-list-view';
import { fmtDate, fmtNumber } from '../../../../src/format';
import { useSession } from '../../../../src/session';
import { DataTable, type DataColumn } from '../../../../src/ui/DataTable';
import { SelectField, type SelectOption } from '../../../../src/ui/SelectField';
import { StatusChip } from '../../../../src/ui/StatusChip';
import { RetainedListTabs } from '../../../../src/ui/RetainedListTabs';
import { color, font } from '../../../../src/ui/theme';

export const SCREEN = SCREENS.find((screen) => screen.code === 'MH-W20')!;

const queueSchema = z.array(inspectionQueueRowSchema);
const structureSchema = z.object({
  sections: z.array(z.object({
    areas: z.array(z.object({ id: z.number(), code: z.string(), name: z.string() })),
  })),
});
const projectSchema = z.object({ thresholds: z.object({ inspectionWaitHours: z.number() }) });
type QueueRow = z.infer<typeof inspectionQueueRowSchema>;
type RequestType = QueueRow['requestType'];

const PAGE_SIZE = 10;

export default function WebInspectionQueueScreen() {
  const { projectId: rawProjectId, requestIds: rawRequestIds } = useLocalSearchParams<{ projectId: string; requestIds?: string | string[] }>();
  const projectId = Number(rawProjectId);
  const validProjectId = Number.isSafeInteger(projectId) && projectId > 0;
  const { width } = useWindowDimensions();
  const compact = width < 1100;
  const { me } = useSession();
  const project = me?.projects.find((item) => item.id === projectId);
  const canView = Boolean(project?.roles.includes('QC')) && me?.channel === 'WEB';
  const [areaId, setAreaId] = useState('');
  const [requestType, setRequestType] = useState<RequestType | ''>('');
  const [view, setView] = useRetainedListView(`vinacon:list-view:inspection-queue:${projectId}:${me?.accountId ?? 0}:${rawRequestIds ? 'linked' : 'list'}`);
  const [page, setPage] = useState(1);
  const requestIds = Array.isArray(rawRequestIds) ? rawRequestIds[0] : rawRequestIds;

  const queueQuery = useQ('INSPECTION_QUEUE', {
    projectId,
    view,
    ...(requestIds ? { requestIds } : {}),
    ...(areaId ? { areaId: Number(areaId) } : {}),
    ...(requestType ? { type: requestType } : {}),
  }, { enabled: validProjectId && canView });
  const queueCountsQuery = useQ('INSPECTION_QUEUE', {
    projectId,
    view: 'ALL',
    ...(requestIds ? { requestIds } : {}),
    ...(areaId ? { areaId: Number(areaId) } : {}),
    ...(requestType ? { type: requestType } : {}),
  }, { enabled: validProjectId && canView });
  const structureQuery = useQ('PROJECT_STRUCTURE', { projectId }, { enabled: validProjectId && canView });
  const projectQuery = useQ('PROJECT', { projectId }, { enabled: validProjectId && canView });

  const parsedRows = queueSchema.safeParse(queueQuery.data);
  const rows = parsedRows.success ? parsedRows.data : [];
  const parsedCountRows = queueSchema.safeParse(queueCountsQuery.data);
  const countRows = parsedCountRows.success ? parsedCountRows.data : [];
  const counts = {
    open: countRows.filter((row) => row.status === INSPECTION_QUEUE_STATUS.WAITING || row.status === INSPECTION_QUEUE_STATUS.ON_HOLD).length,
    processed: countRows.filter((row) => row.status !== INSPECTION_QUEUE_STATUS.WAITING && row.status !== INSPECTION_QUEUE_STATUS.ON_HOLD).length,
    total: countRows.length,
  };
  const structure = structureSchema.safeParse(structureQuery.data);
  const areas = structure.success ? structure.data.sections.flatMap((section) => section.areas) : [];
  const projectInfo = projectSchema.safeParse(projectQuery.data);
  const inspectionWaitHours = projectInfo.success ? projectInfo.data.thresholds.inspectionWaitHours : null;
  const areaOptions: SelectOption[] = [
    { value: '', label: 'Tất cả' },
    ...areas.map((area) => ({ value: String(area.id), label: `${area.code} · ${area.name}` })),
  ];
  const requestTypeOptions: SelectOption[] = [
    { value: '', label: 'Tất cả' },
    ...INSPECTION_REQUEST_TYPES.map((value) => ({ value, label: INSPECTION_REQUEST_TYPE_LABEL[value] })),
  ];
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const firstRow = rows.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1;
  const lastRow = Math.min(safePage * PAGE_SIZE, rows.length);
  const error = queueQuery.error ?? structureQuery.error ?? projectQuery.error;

  const columns: DataColumn<QueueRow>[] = [
    { key: 'task', label: 'Công việc', width: 200, sortValue: (row) => row.taskCode, render: (row) => <Text numberOfLines={1} style={styles.cell}>{row.taskCode} {row.taskName}</Text> },
    { key: 'point', label: 'Mốc kiểm', width: 170, sortValue: (row) => row.pointName, render: (row) => <Text numberOfLines={1} style={styles.cell}>{row.pointName}</Text> },
    { key: 'type', label: 'Loại', width: 120, sortValue: (row) => requestTypeLabel(row), render: (row) => <StatusChip label={requestTypeLabel(row)} colorName="blue" numberOfLines={1} /> },
    { key: 'status', label: 'Trạng thái', width: 105, render: (row) => <Text style={styles.cell}>{INSPECTION_REQUEST_STATUS_LABEL[row.status]}</Text> },
    { key: 'crew', label: 'Tổ', width: 130, sortValue: (row) => row.crewName ?? row.crewCode, render: (row) => <Text numberOfLines={1} style={styles.cell}>{row.crewName ?? row.crewCode ?? '—'}</Text> },
    { key: 'area', label: 'Khu vực', width: 70, sortValue: (row) => row.areaCode, render: (row) => <Text numberOfLines={1} style={styles.cell}>{row.areaCode}</Text> },
  ];
  if (view !== 'PROCESSED') {
    columns.push(
      { key: 'queuedAt', label: 'Vào hàng', width: 150, sortValue: (row) => Date.parse(row.queuedAt), render: (row) => <Text numberOfLines={1} style={styles.cell}>{formatQueueDateTime(row.queuedAt)}</Text> },
      { key: 'waiting', label: 'Đã chờ', width: 100, sortValue: (row) => row.waitingHours, render: (row) => <Text numberOfLines={1} style={styles.cell}>{row.status === 'WAITING' || row.status === 'ON_HOLD' ? formatWaiting(row.waitingHours) : '—'}</Text> },
      {
        key: 'warning',
        label: 'Cảnh báo',
        width: 212,
        sortValue: (row) => row.overdue,
        render: (row) => (row.status === 'WAITING' || row.status === 'ON_HOLD') && row.overdue
          ? <OverdueChip hours={inspectionWaitHours} />
          : <View />,
      },
    );
  }
  if (view !== 'OPEN') {
    columns.push(
      { key: 'conclusion', label: 'Kết luận', width: 110, render: (row) => <Text style={styles.cell}>{row.conclusion ? CONCLUSION_LABEL[row.conclusion] : '—'}</Text> },
      { key: 'inspector', label: 'Người kiểm', width: 140, sortValue: (row) => row.inspectorName, render: (row) => <Text numberOfLines={1} style={styles.cell}>{row.inspectorName ?? '—'}</Text> },
      { key: 'recordedAt', label: 'Thời điểm xử lý', width: 150, sortValue: (row) => Date.parse(row.recordedAt ?? row.closedAt ?? row.queuedAt), render: (row) => <Text numberOfLines={1} style={styles.cell}>{row.recordedAt || row.closedAt ? formatQueueDateTime(row.recordedAt ?? row.closedAt!) : '—'}</Text> },
      { key: 'withdrawReason', label: 'Lý do rút', width: 220, render: (row) => <Text numberOfLines={2} style={styles.cell}>{row.withdrawReason ?? '—'}</Text> },
    );
  }

  function openTask(taskId: number) {
    router.push(`/web/p/${projectId}/tasks/${taskId}` as never);
  }

  function openRow(row: QueueRow) {
    if (row.status === 'INSPECTED' && row.inspectionId !== null) {
      router.push(`/web/p/${projectId}/tasks/${row.taskId}?inspectionId=${row.inspectionId}` as never);
      return;
    }
    openTask(row.taskId);
  }

  if (!validProjectId) return <Text style={styles.state}>Không tìm thấy dự án.</Text>;
  if (!canView) return <Text style={styles.state}>Màn hình này dành cho QC trên Web.</Text>;

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={[styles.heading, compact && styles.headingCompact]}>
        <Text style={styles.title}>{SCREEN.name}</Text>
        <View style={styles.readOnlyBadge}>
          <Text style={styles.readOnlyText}>Chỉ xem · ghi kết quả trên ứng dụng điện thoại</Text>
        </View>
      </View>
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error instanceof Error ? error.message : 'Không tải được hàng chờ kiểm.'}</Text> : null}
      <RetainedListTabs value={view} counts={counts} onChange={(next) => { setView(next); setPage(1); }} />
      <View style={[styles.filterRow, compact && styles.filterRowCompact]}>
        <View style={styles.filterItem}>
          <SelectField
            label="Khu vực"
            value={areaId}
            options={areaOptions} allOptionValue=""
            onChange={(value) => { setAreaId(value); setPage(1); }}
            style={styles.webSelect}
            labelStyle={styles.webFilterLabel}
            valueStyle={styles.webFilterValue}
          />
        </View>
        <View style={styles.filterItem}>
          <SelectField
            label="Loại mốc"
            value={requestType}
            options={requestTypeOptions} allOptionValue=""
            onChange={(value) => { setRequestType(value as RequestType | ''); setPage(1); }}
            style={styles.webSelect}
            labelStyle={styles.webFilterLabel}
            valueStyle={styles.webFilterValue}
          />
        </View>
      </View>
      <Text style={styles.caption}>
        Số liệu lúc {formatQueueDateTime(new Date(queueQuery.dataUpdatedAt || Date.now()).toISOString())} · {view === 'PROCESSED' ? 'Đã kiểm, Đã rút xếp mới nhất trước' : 'mốc trước thi công xếp trước, Tạm rời xếp cuối'} · mọi QC của dự án thấy cùng hàng chờ
      </Text>
      {queueQuery.isLoading ? <ActivityIndicator color={color.primary} /> : null}
      <DataTable
        columns={columns}
        rows={rows}
        pagination={{ page: safePage, pageSize: PAGE_SIZE, onSort: () => setPage(1) }}
        tableWidth={columns.reduce((total, column) => total + (column.width ?? 0), 0)}
        getRowKey={(row) => row.requestId}
        getRowOpacity={(row) => row.status === INSPECTION_QUEUE_STATUS.ON_HOLD || INSPECTION_QUEUE_PROCESSED_STATUSES.some((status) => status === row.status) ? 0.55 : 1}
        onRowPress={openRow}
        emptyLabel={view === 'PROCESSED' ? 'Chưa có yêu cầu kiểm đã xử lý.' : view === 'ALL' ? 'Chưa có yêu cầu kiểm.' : 'Không có yêu cầu kiểm đang chờ.'}
      />
      <View style={styles.pagination}>
        <Text style={styles.paginationText}>{firstRow}–{lastRow} trên {rows.length}</Text>
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: safePage <= 1 }} disabled={safePage <= 1} onPress={() => setPage((current) => Math.max(1, current - 1))}>
          <Text style={[styles.paginationText, safePage <= 1 && styles.paginationDisabled]}>‹ Trước</Text>
        </Pressable>
        <Text style={styles.paginationText}>Trang {safePage}</Text>
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: safePage >= pageCount }} disabled={safePage >= pageCount} onPress={() => setPage((current) => Math.min(pageCount, current + 1))}>
          <Text style={[styles.paginationText, safePage >= pageCount && styles.paginationDisabled]}>Sau ›</Text>
        </Pressable>
      </View>
      <Text style={styles.footerNote}>
        {inspectionWaitHours === null
          ? `Chờ ${WARNING_LABEL.INSPECTION_WAIT_OVERDUE} thì có nhãn ${WARNING_LABEL.ATTENTION}; QC được nhắc và Điều phối viên phụ trách được báo. Ghi kết quả kiểm trên ứng dụng điện thoại.`
          : `Chờ quá ${fmtNumber(inspectionWaitHours)} giờ thì có nhãn ${WARNING_LABEL.ATTENTION}; QC được nhắc và Điều phối viên phụ trách được báo. Ghi kết quả kiểm trên ứng dụng điện thoại.`}
      </Text>
    </ScrollView>
  );
}

function OverdueChip({ hours }: { hours: number | null }) {
  const label = hours === null
    ? WARNING_LABEL.ATTENTION
    : `${WARNING_LABEL.ATTENTION} · Chờ kiểm quá ${fmtNumber(hours)} giờ`;
  return <StatusChip label={label} colorName="orange" style={styles.warningChip} numberOfLines={1} />;
}

function requestTypeLabel(row: QueueRow): string {
  return row.isSupplementary
    ? INSPECTION_REQUEST_TYPE_LABEL.SUPPLEMENTARY
    : INSPECTION_REQUEST_TYPE_LABEL[row.requestType];
}

function formatQueueDateTime(value: string): string {
  const date = new Date(value);
  const time = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(date);
  return `${time} ${fmtDate(value.slice(0, 10))}`;
}

function formatWaiting(value: number): string {
  const totalMinutes = Math.max(0, Math.round(value * 60));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0 && minutes > 0) return `${fmtNumber(hours)} giờ ${fmtNumber(minutes)} phút`;
  if (hours > 0) return `${fmtNumber(hours)} giờ`;
  return `${fmtNumber(minutes)} phút`;
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, gap: 16, backgroundColor: color.bg },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16 },
  headingCompact: { alignItems: 'flex-start', flexDirection: 'column' },
  title: { color: color.text, fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '600' },
  readOnlyBadge: { alignSelf: 'flex-start', paddingVertical: 4, paddingHorizontal: 10, borderRadius: 14, backgroundColor: '#E5E7EB' },
  readOnlyText: { color: '#374151', fontFamily: font.family, fontSize: 12, lineHeight: 16, fontWeight: '500' },
  filterRow: { flexDirection: 'row', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 },
  filterRowCompact: { flexDirection: 'column', alignItems: 'stretch' },
  filterItem: { width: 200, maxWidth: '100%' },
  webSelect: { minHeight: 36, height: 36, borderRadius: 8 },
  webFilterLabel: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  webFilterValue: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  caption: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  cell: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  warningChip: { borderWidth: 1, borderColor: color.status.orange[1], borderRadius: 4 },
  pagination: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingVertical: 8 },
  paginationText: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  paginationDisabled: { opacity: 0.55 },
  footerNote: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  error: { color: '#991B1B', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  state: { padding: 16, color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
});
