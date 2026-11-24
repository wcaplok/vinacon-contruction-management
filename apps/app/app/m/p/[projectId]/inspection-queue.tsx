// MH-M13 Hàng chờ kiểm trên Mobile
import { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  CONCLUSION_LABEL,
  INSPECTION_REQUEST_TYPE_LABEL,
  INSPECTION_REQUEST_TYPES,
  INSPECTION_REQUEST_STATUS_LABEL,
  INSPECTION_QUEUE_STATUS,
  SCREENS,
  WARNING_LABEL,
  inspectionQueueRowSchema,
} from '@vinacon/shared';
import { z } from 'zod';
import { useQ } from '../../../../src/api/hooks';
import { useRetainedListView } from '../../../../src/api/use-retained-list-view';
import { fmtDate, fmtNumber } from '../../../../src/format';
import { useSession } from '../../../../src/session';
import { Button } from '../../../../src/ui/Button';
import { SelectField, type SelectOption } from '../../../../src/ui/SelectField';
import { StatusChip } from '../../../../src/ui/StatusChip';
import { RetainedListTabs } from '../../../../src/ui/RetainedListTabs';
import { color, font } from '../../../../src/ui/theme';

export const SCREEN = SCREENS.find((screen) => screen.code === 'MH-M13')!;
const INSPECTION_SCREEN = SCREENS.find((screen) => screen.code === 'MH-M14')!;

const queueSchema = z.array(inspectionQueueRowSchema);
const structureSchema = z.object({
  sections: z.array(z.object({
    areas: z.array(z.object({ id: z.number(), code: z.string(), name: z.string() })),
  })),
});
const projectSchema = z.object({ thresholds: z.object({ inspectionWaitHours: z.number() }) });
type QueueRow = z.infer<typeof inspectionQueueRowSchema>;
type RequestType = QueueRow['requestType'];

export default function MobileInspectionQueueScreen() {
  const { projectId: rawProjectId, requestIds: rawRequestIds } = useLocalSearchParams<{ projectId: string; requestIds?: string | string[] }>();
  const projectId = Number(rawProjectId);
  const validProjectId = Number.isSafeInteger(projectId) && projectId > 0;
  const { me } = useSession();
  const project = me?.projects.find((item) => item.id === projectId);
  const canView = Boolean(project?.roles.includes('QC')) && me?.channel === 'MOBILE';
  const [areaId, setAreaId] = useState('');
  const [requestType, setRequestType] = useState<RequestType | ''>('');
  const [view, setView] = useRetainedListView(`vinacon:list-view:inspection-queue:${projectId}:${me?.accountId ?? 0}:${rawRequestIds ? 'linked' : 'list'}`);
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
    ...areas.map((area) => ({ value: String(area.id), label: area.name })),
  ];
  const requestTypeOptions: SelectOption[] = [
    { value: '', label: 'Tất cả' },
    ...INSPECTION_REQUEST_TYPES.map((value) => ({ value, label: INSPECTION_REQUEST_TYPE_LABEL[value] })),
  ];
  const showFilters = rows.length > 0 || Boolean(areaId || requestType) || queueQuery.isLoading;
  const error = queueQuery.error ?? structureQuery.error ?? projectQuery.error;

  function openRequest(requestId: number) {
    const route = INSPECTION_SCREEN.route.replace('[requestId]', String(requestId));
    router.push(route as never);
  }

  function openRow(row: QueueRow) {
    if (row.status === 'INSPECTED' && row.inspectionId !== null) {
      router.push(`/m/inspections/${row.inspectionId}?fromQueue=1` as never);
      return;
    }
    if (row.status === 'WITHDRAWN') return;
    openRequest(row.requestId);
  }

  if (!validProjectId) return <Text style={styles.state}>Không tìm thấy dự án.</Text>;
  if (!canView) return <Text style={styles.state}>Màn hình này dành cho QC trên Mobile.</Text>;

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Text style={styles.title}>{SCREEN.name}</Text>
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error instanceof Error ? error.message : 'Không tải được hàng chờ kiểm.'}</Text> : null}
      <RetainedListTabs value={view} counts={counts} onChange={setView} />
      {showFilters ? (
        <View style={styles.filterRow}>
          <View style={styles.filterItem}>
            <SelectField
              label="Khu vực"
              value={areaId}
              options={areaOptions}
              onChange={setAreaId}
              labelStyle={styles.filterLabel}
              valueStyle={styles.filterValue}
            />
          </View>
          <View style={styles.filterItem}>
            <SelectField
              label="Loại"
              value={requestType}
              options={requestTypeOptions}
              onChange={(value) => setRequestType(value as RequestType | '')}
              labelStyle={styles.filterLabel}
              valueStyle={styles.filterValue}
            />
          </View>
        </View>
      ) : null}
      {!queueQuery.isLoading && showFilters ? (
        <Text style={styles.summary}>{rows.length} yêu cầu · {view === 'PROCESSED' ? 'Đã kiểm, Đã rút xếp mới nhất trước' : 'mốc trước thi công xếp trước, Tạm rời xếp cuối; trong nhóm, yêu cầu vào hàng chờ lâu nhất lên đầu'}</Text>
      ) : null}
      {queueQuery.isLoading ? <ActivityIndicator color={color.primary} /> : null}
      {!queueQuery.isLoading && rows.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyText}>{view === 'PROCESSED' ? 'Chưa có yêu cầu kiểm đã xử lý.' : view === 'ALL' ? 'Chưa có yêu cầu kiểm.' : 'Không có yêu cầu kiểm đang chờ.'}</Text>
        </View>
      ) : null}
      {rows.map((row, index) => (
        <View key={`${row.requestId}:${row.status}:${row.inspectionId ?? 'open'}:${index}`} style={[styles.card, (row.status === INSPECTION_QUEUE_STATUS.ON_HOLD || row.status === INSPECTION_QUEUE_STATUS.INSPECTED || row.status === INSPECTION_QUEUE_STATUS.WITHDRAWN) && styles.onHoldCard]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={row.status === 'INSPECTED' ? `Mở lần kiểm ${row.taskCode} ${row.taskName}` : `Mở yêu cầu kiểm ${row.taskCode} ${row.taskName}`}
            accessibilityState={{ disabled: row.status === 'WITHDRAWN' }}
            disabled={row.status === 'WITHDRAWN'}
            onPress={() => openRow(row)}
            style={styles.cardContent}
          >
            <View style={styles.chips}>
              <StatusChip label={INSPECTION_REQUEST_STATUS_LABEL[row.status]} colorName={row.status === 'INSPECTED' ? 'green' : row.status === 'WITHDRAWN' || row.status === 'ON_HOLD' ? 'gray' : 'blue'} numberOfLines={1} />
              <StatusChip label={requestTypeLabel(row)} colorName="blue" numberOfLines={1} />
              {(row.status === 'WAITING' || row.status === 'ON_HOLD') && row.overdue ? <OverdueChip hours={inspectionWaitHours} /> : null}
            </View>
            <Text style={styles.taskName}>{row.taskCode} {row.taskName}</Text>
            <Text style={styles.pointName}>{row.pointName}</Text>
            <Text style={styles.metadata}>
              {row.crewName ?? row.crewCode ?? 'Chưa phân tổ'} · {row.areaName} · {(row.status === 'WAITING' || row.status === 'ON_HOLD')
                ? `Vào hàng ${formatQueueDateTime(row.queuedAt)} · Đã chờ ${formatWaiting(row.waitingHours)}`
                : row.status === 'INSPECTED'
                  ? `${row.inspectorName ?? 'Không rõ người kiểm'} · ${row.recordedAt ? formatQueueDateTime(row.recordedAt) : 'Không rõ thời điểm'}`
                  : `Rút lúc ${row.closedAt ? formatQueueDateTime(row.closedAt) : 'không rõ thời điểm'}`}
            </Text>
            {row.conclusion ? <Text style={styles.metadata}>Kết luận: {CONCLUSION_LABEL[row.conclusion]}</Text> : null}
            {row.withdrawReason ? <Text style={styles.metadata}>Lý do rút: {row.withdrawReason}</Text> : null}
          </Pressable>
          {row.status === 'INSPECTED' ? <Button label="Mở lần kiểm" onPress={() => openRow(row)} style={styles.actionButton} /> : null}
          {row.status === 'WAITING' || row.status === 'ON_HOLD' ? <Button label="Thực hiện kiểm" onPress={() => openRow(row)} style={styles.actionButton} /> : null}
        </View>
      ))}
      {rows.some((row) => (row.status === 'WAITING' || row.status === 'ON_HOLD') && row.overdue) ? (
        <Text style={styles.footerNote}>
          Mọi QC của dự án thấy cùng hàng chờ. {inspectionWaitHours === null
            ? `Chờ ${WARNING_LABEL.INSPECTION_WAIT_OVERDUE} thì có nhãn cảnh báo.`
            : `Chờ quá ${fmtNumber(inspectionWaitHours)} giờ thì có nhãn cảnh báo.`}
        </Text>
      ) : null}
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
  page: { flexGrow: 1, gap: 12, padding: 16, paddingBottom: 24, backgroundColor: color.bgMuted },
  title: { color: color.text, fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '600' },
  filterRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  filterItem: { flex: 1, minWidth: 0 },
  filterLabel: { fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '500' },
  filterValue: { fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  summary: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  card: { gap: 8, padding: 16, borderRadius: 12, backgroundColor: color.bg },
  onHoldCard: { opacity: 0.55 },
  cardContent: { gap: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  warningChip: { borderWidth: 1, borderColor: color.status.orange[1], borderRadius: 4 },
  taskName: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  pointName: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  metadata: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  actionButton: { alignSelf: 'stretch' },
  empty: { minHeight: 120, alignItems: 'center', justifyContent: 'center', padding: 16, borderRadius: 12, backgroundColor: color.bg },
  emptyText: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24, textAlign: 'center' },
  footerNote: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  error: { color: '#991B1B', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  state: { padding: 16, color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
});
