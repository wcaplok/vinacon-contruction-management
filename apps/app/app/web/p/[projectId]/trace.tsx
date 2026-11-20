// MH-W25 Truy vết Công việc
import { useEffect, useMemo, useRef, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import {
  APPLY_STATUS_LABEL,
  CONCLUSION_LABEL,
  ISSUE_STATUS_LABEL,
  POINT_TIMING_LABEL,
  ROLE_LABEL,
  SCREENS,
  TASK_STATUSES,
  TASK_STATUS_LABEL,
  timelineItemSchema,
  taskCardSchema,
  taskDetailSchema,
  type TaskStatus,
  type TimelineItem,
} from '@vinacon/shared';
import { ActivityIndicator, Image, Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { z } from 'zod';
import { useQ } from '../../../../src/api/hooks';
import { downloadInspectionPdf, getApiUrl } from '../../../../src/api/client';
import { fmtDateTime, fmtNumber } from '../../../../src/format';
import { useSession } from '../../../../src/session';
import { Button } from '../../../../src/ui/Button';
import { DataTable, type DataColumn } from '../../../../src/ui/DataTable';
import type { TableSort } from '../../../../src/ui/table-sort';
import { SelectField, type SelectOption } from '../../../../src/ui/SelectField';
import { StatusChip } from '../../../../src/ui/StatusChip';
import { TaskStatusChip } from '../../../../src/ui/TaskStatusChip';
import { clampPhotoIndex } from '../../../../src/ui/photo-navigation';
import { color, font } from '../../../../src/ui/theme';

export const SCREEN = SCREENS.find((screen) => screen.code === 'MH-W25')!;

const trackingSchema = z.object({ items: z.array(taskCardSchema), total: z.number() });
const inspectionSchema = z.object({
  inspection: z.object({
    id: z.number(), taskId: z.number(), taskCode: z.string(), taskName: z.string(), taskStatus: z.string(),
    conclusion: z.string(), applyStatus: z.string(), inspectorName: z.string(), recordedAt: z.string(),
    receivedAt: z.string().nullable(), remark: z.string().nullable(),
  }),
  task: z.object({ id: z.number(), code: z.string(), name: z.string(), projectId: z.number(), projectName: z.string(), areaCode: z.string(), areaName: z.string() }),
  point: z.object({ id: z.number(), name: z.string(), timing: z.enum(['BEFORE', 'AFTER']) }),
  criteria: z.array(z.object({ criterionId: z.number(), content: z.string(), result: z.string(), defectDescription: z.string().nullable() })),
  photos: z.array(z.object({ url: z.string(), fileKey: z.string(), criterionId: z.number().nullable(), takenAt: z.string() })),
  previousInspectionId: z.number().nullable(),
  linkedIssues: z.array(z.object({ id: z.number(), content: z.string(), status: z.string() })),
});
const traceSourceLabels: Record<string, string> = {
  'MH-W21': 'Bảng tổng quan',
  'MH-W22': 'Báo cáo tiến độ',
  'MH-W23': 'Báo cáo chất lượng',
  'MH-W24': 'Báo cáo vướng mắc',
};

type SearchParam = string | string[] | undefined;
type InspectionDetail = z.infer<typeof inspectionSchema>;

export default function TraceTaskScreen() {
  const {
    projectId: rawProjectId,
    ids: idsParam,
    taskId: taskIdParam,
    inspectionId: inspectionIdParam,
    status: statusParam,
    areaId: areaIdParam,
    sectionId: sectionIdParam,
    crewId: crewIdParam,
    workTypeId: workTypeIdParam,
    warning: warningParam,
    q: queryParam,
    from: fromParam,
    to: toParam,
    traceFromScreen: traceFromScreenParam,
    traceTitle: traceTitleParam,
    traceMetric: traceMetricParam,
    traceFilters: traceFiltersParam,
  } = useLocalSearchParams<{
    projectId: string;
    ids?: SearchParam;
    taskId?: SearchParam;
    inspectionId?: SearchParam;
    status?: SearchParam;
    areaId?: SearchParam;
    sectionId?: SearchParam;
    crewId?: SearchParam;
    workTypeId?: SearchParam;
    warning?: SearchParam;
    q?: SearchParam;
    from?: SearchParam;
    to?: SearchParam;
    traceFromScreen?: SearchParam;
    traceTitle?: SearchParam;
    traceMetric?: SearchParam;
    traceFilters?: SearchParam;
  }>();
  const projectId = Number(rawProjectId);
  const validProjectId = Number.isSafeInteger(projectId) && projectId > 0;
  const { width } = useWindowDimensions();
  const compact = width < 1080;
  const { me, token } = useSession();
  const project = me?.projects.find((item) => item.id === projectId);
  const canView = Boolean(project?.roles.some((role) => ['PROJECT_MANAGER', 'COORDINATOR', 'QC'].includes(role))) && me?.channel === 'WEB';
  const isCoordinator = Boolean(project?.roles.includes('COORDINATOR'));
  const traceFromScreen = firstParam(traceFromScreenParam);
  const reportMode = Boolean(firstParam(idsParam) || traceFromScreen);
  const listPageSize = reportMode ? 10 : 100;
  const [listPage, setListPage] = useState(1);
  const [sort, setSort] = useState<TableSort | null>(null);
  const [selectedTaskOverride, setSelectedTaskOverride] = useState<number | null>(null);
  const [selectedInspectionId, setSelectedInspectionId] = useState<number | null>(() => numberParam(inspectionIdParam));
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);

  useEffect(() => {
    const inspectionId = numberParam(inspectionIdParam);
    if (inspectionId !== null) {
      setActivePhotoIndex(0);
      setSelectedInspectionId(inspectionId);
    }
  }, [inspectionIdParam]);

  useEffect(() => {
    setListPage(1);
    setSelectedTaskOverride(null);
  }, [idsParam, statusParam, areaIdParam, sectionIdParam, crewIdParam, workTypeIdParam, warningParam, queryParam, fromParam, toParam, traceFromScreenParam]);

  const status = enumParam(statusParam, TASK_STATUSES) as TaskStatus | undefined;
  const warning = enumParam(warningParam, ['DUE_SOON', 'OVERDUE', 'BLOCKING_ISSUE', 'ATTENTION'] as const);

  const trackingParams = useMemo(() => ({
    projectId,
    page: reportMode ? listPage : 1,
    pageSize: listPageSize,
    ...(firstParam(idsParam) ? { ids: firstParam(idsParam)! } : {}),
    ...(status ? { status } : {}),
    ...(numberParam(areaIdParam) === null ? {} : { areaId: numberParam(areaIdParam)! }),
    ...(numberParam(sectionIdParam) === null ? {} : { sectionId: numberParam(sectionIdParam)! }),
    ...(numberParam(crewIdParam) === null ? {} : { crewId: numberParam(crewIdParam)! }),
    ...(numberParam(workTypeIdParam) === null ? {} : { workTypeId: numberParam(workTypeIdParam)! }),
    ...(warning ? { warning } : {}),
    ...(firstParam(fromParam) ? { from: firstParam(fromParam)! } : {}),
    ...(firstParam(toParam) ? { to: firstParam(toParam)! } : {}),
    ...(firstParam(queryParam) ? { q: firstParam(queryParam)! } : {}),
    ...(isCoordinator ? { myAreasOnly: true } : {}),
  }), [projectId, idsParam, status, areaIdParam, sectionIdParam, crewIdParam, workTypeIdParam, warning, fromParam, toParam, queryParam, isCoordinator, reportMode, listPage, listPageSize]);

  const trackingQuery = useQ('TASK_TRACKING', trackingParams, { enabled: validProjectId && canView, allPages: reportMode && sort !== null });
  const trackingResult = trackingSchema.safeParse(trackingQuery.data);
  const tasks = trackingResult.success ? trackingResult.data.items : [];
  const trackingTotal = trackingResult.success ? trackingResult.data.total : 0;
  const pageCount = Math.max(1, Math.ceil(trackingTotal / listPageSize));
  const firstTaskOnPage = trackingTotal === 0 ? 0 : (listPage - 1) * listPageSize + 1;
  const lastTaskOnPage = Math.min(listPage * listPageSize, trackingTotal);
  const requestedTaskId = numberParam(taskIdParam);
  const selectedTaskId = selectedTaskOverride !== null && tasks.some((task) => task.id === selectedTaskOverride)
    ? selectedTaskOverride
    : requestedTaskId ?? tasks[0]?.id ?? null;
  const taskQuery = useQ('TASK', { taskId: selectedTaskId ?? 0 }, { enabled: selectedTaskId !== null && canView });
  const timelineQuery = useQ('TASK_TIMELINE', { taskId: selectedTaskId ?? 0 }, { enabled: selectedTaskId !== null && canView });
  const inspectionQuery = useQ('INSPECTION', { inspectionId: selectedInspectionId ?? 0 }, { enabled: selectedInspectionId !== null && canView });
  const taskResult = taskDetailSchema.safeParse(taskQuery.data);
  const task = taskResult.success ? taskResult.data : null;
  const timelineResult = timelineItemSchema.array().safeParse(timelineQuery.data);
  const timeline = timelineResult.success ? timelineResult.data : [];
  const inspectionResult = inspectionSchema.safeParse(inspectionQuery.data);
  const inspection = inspectionResult.success ? inspectionResult.data : null;
  const sourceLabel = traceFromScreen ? traceSourceLabels[traceFromScreen] ?? 'Báo cáo' : 'Báo cáo';
  const reportTitle = firstParam(traceTitleParam) ?? 'Danh sách Công việc';
  const traceMetric = firstParam(traceMetricParam);
  const reportSubtitle = reportMode
    ? `Từ ${sourceLabel}${traceMetric && traceMetric !== sourceLabel ? `, bảng ${traceMetric}` : ''}${firstParam(traceFiltersParam) ? ` · Bộ lọc: ${firstParam(traceFiltersParam)}` : ''} · Số liệu tính lúc ${fmtDateTime(new Date().toISOString())}`
    : null;
  const tableColumns: DataColumn<z.infer<typeof taskCardSchema>>[] = [
    { key: 'code', label: 'Mã', width: 80, sortValue: (row) => row.code, render: (item) => <Text numberOfLines={1} style={styles.reportCellText}>{item.code}</Text> },
    { key: 'name', label: 'Tên Công việc', width: 190, sortValue: (row) => row.name, render: (item) => <Text numberOfLines={1} style={styles.reportCellText}>{item.name}</Text> },
    { key: 'crew', label: 'Tổ', width: 130, sortValue: (row) => row.crewName, render: (item) => <Text numberOfLines={1} style={styles.reportCellText}>{item.crewName ?? 'Chưa phân Tổ'}</Text> },
    { key: 'status', label: 'Trạng thái', width: 200, sortValue: (row) => TASK_STATUS_LABEL[row.status], render: (item) => <TaskStatusChip status={item.status} /> },
  ];
  const taskOptions: SelectOption[] = tasks.map((item) => ({ value: String(item.id), label: `${item.code} ${item.name}` }));
  const inspections = task?.points.flatMap((point) => point.inspections.map((item) => ({ ...item, pointName: point.name, timing: point.timing })))
    .sort((left, right) => Date.parse(left.recordedAt) - Date.parse(right.recordedAt)) ?? [];

  function openInspection(inspectionId: number) {
    setActivePhotoIndex(0);
    setSelectedInspectionId(inspectionId);
  }

  function openTaskDetail() {
    if (task) router.push(`/web/p/${projectId}/tasks/${task.id}` as never);
  }

  if (!validProjectId) return <Text style={styles.state}>Không tìm thấy dự án.</Text>;
  if (!canView) return <Text style={styles.state}>Bạn không có quyền truy vết Công việc trên Web.</Text>;

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={[styles.heading, reportMode && styles.headingReport, compact && styles.headingCompact]}>
        <Text style={styles.title}>{reportMode ? `${reportTitle} (${fmtNumber(trackingTotal)})` : 'Truy vết Công việc'}</Text>
        <View style={styles.headingActions}>
          {reportMode ? null : <Button kind="secondary" size="compact" label="Mở chi tiết Công việc" disabled={!task} onPress={openTaskDetail} />}
          <Button kind="secondary" size="compact" label="Xuất Excel" disabled />
        </View>
      </View>

      {reportSubtitle ? <Text style={styles.reportSubtitle}>{reportSubtitle}</Text> : null}

      {reportMode ? null : <View style={[styles.filterRow, compact && styles.filterRowCompact]}>
          <SelectField
            label="Công việc"
            value={selectedTaskId === null ? '' : String(selectedTaskId)}
            options={taskOptions}
            onChange={(value) => setSelectedTaskOverride(Number(value))}
            placeholder={trackingQuery.isLoading ? 'Đang tải danh sách…' : 'Chọn Công việc'}
            disabled={taskOptions.length === 0}
            style={styles.taskSelect}
          />
      </View>}

      {trackingQuery.error ? <Text accessibilityRole="alert" style={styles.error}>{trackingQuery.error instanceof Error ? trackingQuery.error.message : 'Không tải được danh sách Công việc.'}</Text> : null}
      {taskQuery.error ? <Text accessibilityRole="alert" style={styles.error}>{taskQuery.error instanceof Error ? taskQuery.error.message : 'Không tải được hồ sơ Công việc.'}</Text> : null}
      {timelineQuery.error ? <Text accessibilityRole="alert" style={styles.error}>{timelineQuery.error instanceof Error ? timelineQuery.error.message : 'Không tải được dòng thời gian.'}</Text> : null}

      {trackingQuery.isLoading && tasks.length === 0 && !reportMode ? <View style={styles.loading}><ActivityIndicator color={color.primary} /><Text style={styles.meta}>Đang tải danh sách Công việc…</Text></View> : null}
      {!trackingQuery.isLoading && tasks.length === 0 && !reportMode ? <View style={styles.emptyCard}><Text style={styles.emptyTitle}>Không có Công việc phù hợp</Text><Text style={styles.meta}>Không tìm thấy Công việc trong phạm vi truy vết này.</Text></View> : null}

      {selectedTaskId !== null && taskQuery.isLoading && !task ? <View style={styles.loading}><ActivityIndicator color={color.primary} /><Text style={styles.meta}>Đang tải hồ sơ truy vết…</Text></View> : null}
      {reportMode ? (
          <View style={[styles.reportColumns, compact && styles.contentColumnsCompact]}>
            <View style={[styles.reportTaskList, compact && styles.reportTaskListCompact]}>
              {trackingQuery.isLoading && tasks.length === 0
                ? <View style={styles.panelLoading}><ActivityIndicator color={color.primary} /><Text style={styles.meta}>Đang tải danh sách Công việc…</Text></View>
                : <DataTable
                  columns={tableColumns}
                  rows={tasks}
                  sorting={{ value: sort, onChange: (next) => { setSort(next); setListPage(1); } }}
                  pagination={sort ? { page: listPage, pageSize: listPageSize } : undefined}
                  tableWidth={600}
                  rowHeight={48}
                  getRowKey={(item) => item.id}
                  getRowBackgroundColor={(item) => item.id === selectedTaskId ? '#DBEAFE' : undefined}
                  onRowPress={(item) => setSelectedTaskOverride(item.id)}
                  emptyLabel="Không có Công việc trong số liệu này."
                />}
              <View style={styles.pagination}>
                <Text style={styles.paginationText}>{`${firstTaskOnPage}–${lastTaskOnPage} trên ${fmtNumber(trackingTotal)}`}</Text>
                <Pressable accessibilityRole="button" accessibilityState={{ disabled: listPage <= 1 }} disabled={listPage <= 1} onPress={() => { setSelectedTaskOverride(null); setListPage((current) => Math.max(1, current - 1)); }}>
                  <Text style={[styles.paginationText, listPage <= 1 && styles.paginationDisabled]}>‹ Trước</Text>
                </Pressable>
                <Text style={styles.paginationText}>{`Trang ${listPage}`}</Text>
                <Pressable accessibilityRole="button" accessibilityState={{ disabled: listPage >= pageCount }} disabled={listPage >= pageCount} onPress={() => { setSelectedTaskOverride(null); setListPage((current) => Math.min(pageCount, current + 1)); }}>
                  <Text style={[styles.paginationText, listPage >= pageCount && styles.paginationDisabled]}>Sau ›</Text>
                </Pressable>
              </View>
            </View>
            <View style={[styles.panel, styles.reportTimelinePanel, compact && styles.panelCompact]}>
              <Text style={styles.panelTitle}>{`Dòng thời gian${task ? ` · ${task.code}` : ''}`}</Text>
              {task ? <>
                {timelineQuery.isLoading ? <View style={styles.panelLoading}><ActivityIndicator color={color.primary} /><Text style={styles.meta}>Đang tải hoạt động…</Text></View> : null}
                {!timelineQuery.isLoading && timeline.length === 0 ? <Text style={styles.meta}>Chưa có hoạt động được ghi nhận.</Text> : null}
                <View style={styles.timelineList}>
                  {timeline.map((item, index) => <TimelineRow key={`${item.kind}-${item.refId}-${item.at}-${index}`} item={item} onInspectionPress={openInspection} />)}
                </View>
              </> : <Text style={styles.meta}>Chọn Công việc trong danh sách để xem dòng thời gian.</Text>}
            </View>
          </View>
      ) : task ? (
          <View style={[styles.contentColumns, compact && styles.contentColumnsCompact]}>
            <View style={[styles.panel, styles.timelinePanel, compact && styles.panelCompact]}>
              <Text style={styles.panelTitle}>Dòng thời gian</Text>
              {timelineQuery.isLoading ? <View style={styles.panelLoading}><ActivityIndicator color={color.primary} /><Text style={styles.meta}>Đang tải hoạt động…</Text></View> : null}
              {!timelineQuery.isLoading && timeline.length === 0 ? <Text style={styles.meta}>Chưa có hoạt động được ghi nhận.</Text> : null}
              <View style={styles.timelineList}>
                {timeline.map((item, index) => <TimelineRow key={`${item.kind}-${item.refId}-${item.at}-${index}`} item={item} onInspectionPress={openInspection} />)}
              </View>
            </View>

            <View style={[styles.panel, styles.inspectionPanel, compact && styles.panelCompact]}>
              <Text style={styles.panelTitle}>Các lần kiểm</Text>
              {inspections.length === 0 ? <Text style={styles.meta}>Chưa ghi nhận lần kiểm.</Text> : inspections.map((item) => {
                const conclusion = CONCLUSION_LABEL[item.conclusion];
                const applyLabel = APPLY_STATUS_LABEL[item.applyStatus];
                return <Pressable key={item.id} accessibilityRole="button" onPress={() => openInspection(item.id)} style={styles.inspectionRow}>
                  <View style={styles.inspectionHeading}>
                    <Text style={styles.inspectionTitle}>{`${item.pointName} · ${formatTimelineDateTime(item.recordedAt)}`}</Text>
                    <StatusChip label={conclusion} colorName={item.conclusion === 'PASS' ? 'green' : 'red'} />
                  </View>
                  <Text style={styles.meta}>{`Người kiểm: ${item.inspectorName} · ${POINT_TIMING_LABEL[item.timing]}`}</Text>
                  {applyLabel ? <Text style={styles.meta}>{applyLabel}</Text> : null}
                  <View style={styles.inspectionFooter}>
                    <Text style={styles.linkText}>{item.photoCount > 0 ? `${item.photoCount} ảnh · Xem chi tiết` : 'Xem chi tiết'}</Text>
                    <View style={styles.pdfButton} accessibilityLabel="Phiếu PDF, chức năng chưa được triển khai"><Text style={styles.pdfButtonText}>Phiếu PDF</Text></View>
                  </View>
                </Pressable>;
              })}
            </View>
          </View>
        ) : null}

      <InspectionModal
        visible={selectedInspectionId !== null}
        detail={inspection}
        isLoading={inspectionQuery.isLoading}
        error={inspectionQuery.error instanceof Error ? inspectionQuery.error.message : null}
        token={token}
        width={width}
        activePhotoIndex={activePhotoIndex}
        onPhotoIndexChange={setActivePhotoIndex}
        onClose={() => setSelectedInspectionId(null)}
      />
    </ScrollView>
  );
}

function TimelineRow({ item, onInspectionPress }: { item: TimelineItem; onInspectionPress(id: number): void }) {
  const roleLabel = item.actorRole === 'SYSTEM' ? 'Hệ thống' : item.actorRole ? ROLE_LABEL[item.actorRole as keyof typeof ROLE_LABEL] ?? item.actorRole : null;
  const content = <View style={styles.timelineContent}>
    <Text style={styles.timelineTitle}>{item.title}</Text>
    <Text style={styles.timelineMeta}>{item.actorName}{roleLabel ? ` · ${roleLabel}` : ''}</Text>
    <Text style={styles.timelineMeta}>{formatTimelineDateTime(item.at)}</Text>
    {item.deviceTime ? <Text style={styles.timelineMeta}>{`Ghi trên máy ${formatTimelineDateTime(item.deviceTime)} · máy chủ nhận ${formatTimelineDateTime(item.receivedAt ?? item.at)}`}</Text> : null}
    {item.reason ? <Text style={styles.reason}>{`Lý do: ${item.reason}`}</Text> : null}
  </View>;
  return <View style={styles.timelineRow}>
    <View style={styles.timelineRail}><View style={styles.timelineDot} /><View style={styles.timelineLine} /></View>
    {item.kind === 'INSPECTION' && item.refId !== null
      ? <Pressable accessibilityRole="button" onPress={() => onInspectionPress(item.refId!)} style={styles.timelinePressable}>{content}</Pressable>
      : content}
  </View>;
}

function InspectionModal({ visible, detail, isLoading, error, token, width, activePhotoIndex, onPhotoIndexChange, onClose }: {
  visible: boolean;
  detail: InspectionDetail | null;
  isLoading: boolean;
  error: string | null;
  token: string | null;
  width: number;
  activePhotoIndex: number;
  onPhotoIndexChange(index: number): void;
  onClose(): void;
}) {
  const slotWidth = Math.max(0, Math.min(712, width - 88));
  const photoScrollRef = useRef<ScrollView>(null);
    const [pdfExportError, setPdfExportError] = useState<string | null>(null);
    const [exportingPdf, setExportingPdf] = useState(false);

  function handlePhotoScroll(event: NativeSyntheticEvent<NativeScrollEvent>): void {
    const photoCount = detail?.photos.length ?? 0;
    const nextIndex = Math.round(event.nativeEvent.contentOffset.x / slotWidth);
    onPhotoIndexChange(clampPhotoIndex(nextIndex, photoCount));
  }

  function navigateToPhoto(index: number): void {
    if (!detail) return;
    const nextIndex = clampPhotoIndex(index, detail.photos.length);
    onPhotoIndexChange(nextIndex);
    photoScrollRef.current?.scrollTo({ x: nextIndex * slotWidth, animated: true });
  }

    async function exportPdf(): Promise<void> {
      if (!detail || exportingPdf) return;
      setExportingPdf(true);
      setPdfExportError(null);
      try {
        await downloadInspectionPdf({ inspectionId: detail.inspection.id });
      } catch (cause) {
        setPdfExportError(cause instanceof Error ? cause.message : 'Không tải được phiếu PDF.');
      } finally {
        setExportingPdf(false);
      }
    }

  return <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
    <View style={styles.modalOverlay}>
      <View style={styles.modalPanel}>
        <View style={styles.modalHeading}>
          <Text style={styles.modalTitle}>{detail ? `Ảnh kiểm · ${detail.inspection.taskCode}` : 'Ảnh kiểm'}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Đóng hộp thoại" onPress={onClose} style={styles.modalCloseButton}><Text style={styles.modalClose}>×</Text></Pressable>
        </View>
        {isLoading ? <View style={styles.panelLoading}><ActivityIndicator color={color.primary} /><Text style={styles.meta}>Đang tải chi tiết lần kiểm…</Text></View> : null}
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        {!isLoading && detail ? <>
          <View style={styles.modalInfo}>
            <Text style={styles.modalPoint}>{detail.point.name} · {POINT_TIMING_LABEL[detail.point.timing]}</Text>
            <View style={styles.modalMetaRow}>
              <StatusChip label={CONCLUSION_LABEL[detail.inspection.conclusion as 'PASS' | 'FAIL']} colorName={detail.inspection.conclusion === 'PASS' ? 'green' : 'red'} />
              <Text style={styles.meta}>{detail.inspection.inspectorName} · QC · {formatTimelineDateTime(detail.inspection.recordedAt)}</Text>
            </View>
            {detail.inspection.receivedAt ? <Text style={styles.meta}>{`Máy chủ nhận ${formatTimelineDateTime(detail.inspection.receivedAt)}`}</Text> : null}
            {detail.inspection.remark ? <Text style={styles.modalRemark}>{detail.inspection.remark}</Text> : null}
          </View>
          {detail.criteria.length > 0 ? <View style={styles.criteriaList}>
            {detail.criteria.map((criterion) => <View key={criterion.criterionId} style={styles.criterionRow}>
              <View style={styles.criterionCopy}>
                <Text style={styles.criterionTitle}>{criterion.content}</Text>
                {criterion.defectDescription ? <Text style={styles.meta}>{criterion.defectDescription}</Text> : null}
              </View>
              <StatusChip label={criterion.result === 'PASS' ? 'Đạt' : 'Không đạt'} colorName={criterion.result === 'PASS' ? 'green' : 'red'} />
            </View>)}
          </View> : null}
          {detail.photos.length > 0 ? <>
            <View style={styles.photoStage}>
              <ScrollView
                ref={photoScrollRef}
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                onScroll={handlePhotoScroll}
                scrollEventThrottle={16}
                onMomentumScrollEnd={handlePhotoScroll}
                style={styles.photoScroller}
              >
                {detail.photos.map((photo, index) => <View key={`${photo.fileKey}-${index}`} style={[styles.photoSlot, { width: slotWidth }]}>
                    <AuthorizedPhoto photo={photo} token={token} index={index} />
                </View>)}
              </ScrollView>
              {detail.photos.length > 1 ? <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Ảnh trước"
                  accessibilityState={{ disabled: activePhotoIndex === 0 }}
                  disabled={activePhotoIndex === 0}
                  onPress={() => navigateToPhoto(activePhotoIndex - 1)}
                  style={[styles.photoArrowButton, styles.photoPreviousButton, activePhotoIndex === 0 && styles.photoArrowDisabled]}
                >
                  <Text style={styles.photoArrowText}>‹</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Ảnh sau"
                  accessibilityState={{ disabled: activePhotoIndex >= detail.photos.length - 1 }}
                  disabled={activePhotoIndex >= detail.photos.length - 1}
                  onPress={() => navigateToPhoto(activePhotoIndex + 1)}
                  style={[styles.photoArrowButton, styles.photoNextButton, activePhotoIndex >= detail.photos.length - 1 && styles.photoArrowDisabled]}
                >
                  <Text style={styles.photoArrowText}>›</Text>
                </Pressable>
              </> : null}
            </View>
            <View style={styles.photoMetaRow}>
              <Text style={styles.meta}>{`Ảnh ${activePhotoIndex + 1}/${detail.photos.length} · ${detail.photos[activePhotoIndex] ? formatTimelineDateTime(detail.photos[activePhotoIndex]!.takenAt) : ''}${detail.photos.length > 1 ? ' · dùng mũi tên hoặc vuốt ngang để chuyển ảnh' : ''}`}</Text>
            </View>
            <PhotoCriterionNote detail={detail} photoIndex={activePhotoIndex} />
          </> : <Text style={styles.emptyPhoto}>Lần kiểm này chưa có ảnh.</Text>}
          {detail.linkedIssues.length > 0 ? <View style={styles.linkedIssues}>
            <Text style={styles.fieldLabel}>Vướng mắc liên quan</Text>
            {detail.linkedIssues.map((issue) => <Text key={issue.id} style={styles.meta}>{`${issue.content} · ${ISSUE_STATUS_LABEL[issue.status as keyof typeof ISSUE_STATUS_LABEL] ?? issue.status}`}</Text>)}
          </View> : null}
        </> : null}
          {pdfExportError ? <Text accessibilityRole="alert" style={styles.error}>{pdfExportError}</Text> : null}
          <View style={styles.modalActions}>
            <Button kind="secondary" size="compact" label="Đóng" onPress={onClose} />
            <Button size="compact" label={exportingPdf ? 'Đang xuất…' : 'Xuất phiếu PDF'} disabled={!detail || exportingPdf} onPress={() => void exportPdf()} />
          </View>
      </View>
    </View>
  </Modal>;
}

function AuthorizedPhoto({ photo, token, index }: { photo: InspectionDetail['photos'][number]; token: string | null; index: number }) {
  const [source, setSource] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setSource(null);
    setFailed(false);
    if (!token) {
      setFailed(true);
      return;
    }
    const controller = new AbortController();
    let objectUrl: string | null = null;
    void fetch(getApiUrl(photo.url), {
      headers: { Authorization: `Bearer ${token}`, 'X-Channel': 'WEB' },
      signal: controller.signal,
    }).then(async (response) => {
      if (!response.ok) throw new Error('Không tải được ảnh kiểm.');
      return response.blob();
    }).then((blob) => {
      objectUrl = URL.createObjectURL(blob);
      setSource(objectUrl);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [photo.url, token]);

  if (source) return <Image source={{ uri: source }} resizeMode="contain" style={styles.photoImage} accessibilityLabel={`Ảnh kiểm ${index + 1}`} />;
  if (failed) return <Text style={styles.error}>Không tải được ảnh kiểm.</Text>;
  return <ActivityIndicator color={color.primary} />;
}

function firstParam(value: SearchParam): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Chú thích ảnh đang xem: ảnh gắn tiêu chí thì hiện nội dung tiêu chí và mô tả lỗi của tiêu chí đó;
 * ảnh chung (criterionId null) thì hiện ghi chú của lần kiểm.
 */
function PhotoCriterionNote({ detail, photoIndex }: { detail: InspectionDetail; photoIndex: number }) {
  const photo = detail.photos[photoIndex];
  if (!photo) return null;
  const criterion = photo.criterionId === null
    ? undefined
    : detail.criteria.find((item) => item.criterionId === photo.criterionId);
  if (!criterion) {
    return <View style={styles.photoNote}>
      <Text style={styles.photoNoteTitle}>Ảnh kiểm chung</Text>
      {detail.inspection.remark ? <Text style={styles.meta}>{detail.inspection.remark}</Text> : null}
    </View>;
  }
  return <View style={styles.photoNote}>
    <Text style={styles.photoNoteTitle}>{criterion.content}</Text>
    {criterion.defectDescription ? <Text style={styles.photoNoteDefect}>{`Mô tả lỗi: ${criterion.defectDescription}`}</Text> : null}
  </View>;
}

function formatTimelineDateTime(value: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(value));
  const part = (type: 'day' | 'month' | 'year' | 'hour' | 'minute') => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('day')}/${part('month')}/${part('year')} ${part('hour')}:${part('minute')}`;
}

function numberParam(value: SearchParam): number | null {
  const parsed = Number(firstParam(value));
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function enumParam<const T extends readonly string[]>(value: SearchParam, allowed: T): T[number] | undefined {
  const selected = firstParam(value);
  return selected && allowed.includes(selected) ? selected : undefined;
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, gap: 16, paddingBottom: 24, backgroundColor: '#FFFFFF' },
  heading: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16 },
  headingCompact: { alignItems: 'flex-start', flexDirection: 'column' },
  headingActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { color: '#1A1A1A', fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '600' },
  filterRow: { flexDirection: 'row', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 },
  filterRowCompact: { flexDirection: 'column', alignItems: 'stretch' },
  taskSelect: { width: 200 },
  fieldLabel: { color: '#1A1A1A', fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  contentColumns: { flexDirection: 'row', alignItems: 'flex-start', gap: 24 },
  contentColumnsCompact: { flexDirection: 'column' },
  panel: { minWidth: 0, flexShrink: 1, gap: 8, padding: 16, borderWidth: 1, borderColor: '#D4D4D4', borderRadius: 8, backgroundColor: '#FFFFFF' },
  panelCompact: { width: '100%', flexGrow: 0, flexShrink: 1 },
  timelinePanel: { width: 560, flexGrow: 0, flexShrink: 1 },
  inspectionPanel: { width: 568, flexGrow: 0, flexShrink: 1 },
  panelTitle: { marginBottom: 4, color: '#1A1A1A', fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  timelineList: { gap: 0 },
  timelineRow: { flexDirection: 'row', alignItems: 'stretch', gap: 12 },
  timelineRail: { width: 10, alignItems: 'center' },
  timelineDot: { zIndex: 1, width: 10, height: 10, marginTop: 6, borderRadius: 5, backgroundColor: '#1D4ED8' },
  timelineLine: { position: 'absolute', top: 6, bottom: 0, width: 2, backgroundColor: '#D4D4D4' },
  timelineContent: { flex: 1, minWidth: 0, gap: 2, paddingBottom: 14 },
  timelinePressable: { flex: 1, minWidth: 0 },
  timelineTitle: { color: '#1A1A1A', fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  timelineMeta: { color: '#5C5C5C', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  meta: { color: '#5C5C5C', fontFamily: font.family, fontSize: 13, lineHeight: 19 },
  reason: { color: '#1A1A1A', fontFamily: font.family, fontSize: 13, lineHeight: 19 },
  inspectionRow: { gap: 6, paddingVertical: 12, borderBottomWidth: 1, borderColor: '#E5E7EB' },
  inspectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  inspectionTitle: { flex: 1, color: '#1A1A1A', fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  inspectionFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  linkText: { color: '#1D4ED8', fontFamily: font.family, fontSize: 13, lineHeight: 20, fontWeight: '600' },
  pdfButton: { minHeight: 30, justifyContent: 'center', paddingHorizontal: 8, borderWidth: 1, borderColor: '#D4D4D4', borderRadius: 6, opacity: 0.5 },
  pdfButtonText: { color: '#1A1A1A', fontFamily: font.family, fontSize: 12, lineHeight: 18, fontWeight: '600' },
  loading: { minHeight: 100, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 },
  panelLoading: { minHeight: 70, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  emptyCard: { gap: 6, padding: 20, borderWidth: 1, borderColor: '#D4D4D4', borderRadius: 8, backgroundColor: '#F9FAFB' },
  emptyTitle: { color: '#1A1A1A', fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  emptyPhoto: { paddingVertical: 24, color: '#5C5C5C', fontFamily: font.family, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  error: { color: '#991B1B', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  state: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  modalOverlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20, backgroundColor: 'rgba(0,0,0,0.45)' },
  modalPanel: { width: '100%', maxWidth: 760, maxHeight: '92%', gap: 12, padding: 24, borderRadius: 12, backgroundColor: '#FFFFFF', shadowColor: '#000000', shadowOpacity: 0.2, shadowRadius: 20, shadowOffset: { width: 0, height: 8 } },
  modalHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  modalTitle: { color: '#1A1A1A', fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '600' },
  modalCloseButton: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
  modalClose: { color: '#5C5C5C', fontFamily: font.family, fontSize: 24, lineHeight: 28 },
  modalInfo: { gap: 8 },
  modalPoint: { color: '#1A1A1A', fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  modalMetaRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10 },
  modalRemark: { color: '#1A1A1A', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  criteriaList: { maxHeight: 140, gap: 8 },
  criterionRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 },
  criterionCopy: { flex: 1, gap: 3, minWidth: 0 },
  criterionTitle: { color: '#1A1A1A', fontFamily: font.family, fontSize: 13, lineHeight: 19, fontWeight: '600' },
  photoStage: { position: 'relative', width: '100%' },
  photoScroller: { flexGrow: 0, width: '100%', height: 330, backgroundColor: '#F3F4F6' },
  photoSlot: { height: 330, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F3F4F6' },
  photoArrowButton: { position: 'absolute', top: '50%', width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: 'rgba(17, 24, 39, 0.76)', zIndex: 2, transform: [{ translateY: -22 }] },
  photoPreviousButton: { left: 12 },
  photoNextButton: { right: 12 },
  photoArrowDisabled: { opacity: 0.4 },
  photoArrowText: { color: '#FFFFFF', fontFamily: font.family, fontSize: 34, lineHeight: 40, fontWeight: '700' },
  photoImage: { width: '100%', height: '100%' },
  photoMetaRow: { flexDirection: 'row', justifyContent: 'space-between' },
  photoNote: { gap: 3, padding: 10, borderRadius: 8, backgroundColor: '#F9FAFB' },
  photoNoteTitle: { color: '#1A1A1A', fontFamily: font.family, fontSize: 13, lineHeight: 19, fontWeight: '600' },
  photoNoteDefect: { color: '#991B1B', fontFamily: font.family, fontSize: 13, lineHeight: 19 },
  linkedIssues: { gap: 4 },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 12 },
  headingReport: { minHeight: 36 },
  reportSubtitle: { color: '#5C5C5C', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  reportColumns: { width: '100%', flexDirection: 'row', alignItems: 'flex-start', gap: 24 },
  reportTaskList: { width: 600, flexGrow: 0, flexShrink: 0, overflow: 'hidden', borderWidth: 1, borderColor: '#D4D4D4', borderRadius: 8, backgroundColor: '#FFFFFF' },
  reportTaskListCompact: { width: '100%', flexShrink: 1 },
  reportTimelinePanel: { width: 528, minHeight: 400, flexGrow: 0, flexShrink: 1 },
  reportCellText: { color: '#1A1A1A', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  pagination: { minHeight: 36, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 16, paddingHorizontal: 12, borderTopWidth: 1, borderColor: '#D4D4D4' },
  paginationText: { color: '#5C5C5C', fontFamily: font.family, fontSize: 13, lineHeight: 20 },
  paginationDisabled: { color: '#9CA3AF' },
});
