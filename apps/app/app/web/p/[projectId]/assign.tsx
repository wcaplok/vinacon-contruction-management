// MH-W15 Giao Công việc cho Tổ
import { useEffect, useMemo, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import {
  CREW_STATUS_LABEL,
  CREW_STATUSES,
  SCREENS,
  TASK_STATUSES,
  TASK_STATUS_LABEL,
  type TaskCardDto,
  type TaskStatus,
} from '@vinacon/shared';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { z } from 'zod';
import { useCmd, useQ } from '../../../../src/api/hooks';
import { useSession } from '../../../../src/session';
import { fmtDate, fmtNumber } from '../../../../src/format';
import { Button } from '../../../../src/ui/Button';
import { DataTable, type DataColumn } from '../../../../src/ui/DataTable';
import { TaskStatusChip } from '../../../../src/ui/TaskStatusChip';
import { color, font } from '../../../../src/ui/theme';

export const SCREEN = SCREENS.find((screen) => screen.code === 'MH-W15')!;

const trackingSchema = z.object({ items: z.array(z.object({
  id: z.number(),
  code: z.string(),
  name: z.string(),
  areaCode: z.string(),
  areaName: z.string(),
  workTypeId: z.number(),
  status: z.enum(TASK_STATUSES),
  plannedStartDate: z.string(),
  effectiveDueDate: z.string(),
  plannedQuantity: z.number().nullable(),
  unit: z.string().nullable(),
})), total: z.number() });

const workTypeDetailSchema = z.object({ workTypeCode: z.string(), workTypeName: z.string() });

const crewLoadSchema = z.array(z.object({
  crewId: z.number(),
  code: z.string(),
  name: z.string(),
  tradeId: z.number(),
  tradeName: z.string(),
  leaderName: z.string().nullable(),
  status: z.enum(CREW_STATUSES),
  tradeMatches: z.boolean(),
  openTasks: z.array(z.object({
    id: z.number(),
    code: z.string(),
    name: z.string(),
    status: z.enum(TASK_STATUSES),
    plannedStartDate: z.string(),
    effectiveDueDate: z.string(),
  })),
}));

type AssignmentTask = z.infer<typeof trackingSchema>['items'][number];
type CrewLoadRow = z.infer<typeof crewLoadSchema>[number];

const crewPageSize = 6;

export default function AssignTaskScreen() {
  const params = useLocalSearchParams<{ projectId: string; taskId?: string | string[]; taskIds?: string | string[] }>();
  const projectId = Number(params.projectId);
  const routeTaskIds = useMemo(() => {
    const singleIds = [firstParam(params.taskId), firstParam(params.taskIds)?.split(',') ?? []].flat();
    return [...new Set(singleIds.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))];
  }, [params.taskId, params.taskIds]);
  const { width } = useWindowDimensions();
  const narrow = width < 760;
  const { me } = useSession();
  const project = me?.projects.find((item) => item.id === projectId);
  const canCoordinate = Boolean(project?.roles.includes('COORDINATOR')) && me?.channel === 'WEB';
  const isActiveProject = project?.status === 'ACTIVE';

  const [selectedTasks, setSelectedTasks] = useState<AssignmentTask[]>([]);
  const [selectedCrewId, setSelectedCrewId] = useState<number | null>(null);
  const [taskPickerOpen, setTaskPickerOpen] = useState(false);
  const [taskSearch, setTaskSearch] = useState('');
  const [crewPage, setCrewPage] = useState(1);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [overlapCrew, setOverlapCrew] = useState<CrewLoadRow | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [routeSelectionApplied, setRouteSelectionApplied] = useState(false);

  const trackingParams = useMemo(() => ({
    projectId,
    page: 1,
    pageSize: 200,
    status: 'UNASSIGNED' as const,
    myAreasOnly: true,
    ...(taskSearch.trim() ? { q: taskSearch.trim() } : {}),
  }), [projectId, taskSearch]);
  const trackingQuery = useQ('TASK_TRACKING', trackingParams, { enabled: projectId > 0 && canCoordinate });
  const parsedTracking = trackingSchema.safeParse(trackingQuery.data);
  const availableTasks = parsedTracking.success ? parsedTracking.data.items : [];
  const totalUnassigned = parsedTracking.success ? parsedTracking.data.total : 0;

  useEffect(() => {
    if (routeSelectionApplied || trackingQuery.isLoading || routeTaskIds.length === 0) {
      if (!trackingQuery.isLoading && routeTaskIds.length === 0) setRouteSelectionApplied(true);
      return;
    }
    const selected = routeTaskIds
      .map((taskId) => availableTasks.find((task) => task.id === taskId))
      .filter((task): task is AssignmentTask => task !== undefined);
    if (selected.length > 0) setSelectedTasks(selected);
    else setMessage('Không tìm thấy Công việc Chưa phân tổ trong khu vực phụ trách.');
    setRouteSelectionApplied(true);
  }, [availableTasks, routeSelectionApplied, routeTaskIds, trackingQuery.isLoading]);

  const selectedTaskIds = selectedTasks.map((task) => task.id);
  const from = selectedTasks.length > 0
    ? selectedTasks.map((task) => task.plannedStartDate).sort()[0]
    : '2000-01-01';
  const to = selectedTasks.length > 0
    ? selectedTasks.map((task) => task.effectiveDueDate).sort().at(-1) ?? '2000-01-01'
    : '2000-01-01';
  const workTypeIds = [...new Set(selectedTasks.map((task) => task.workTypeId))];
  const workTypeId = workTypeIds.length === 1 ? workTypeIds[0] : undefined;
  const crewLoadParams = useMemo(() => ({
    projectId,
    from,
    to,
    ...(workTypeId === undefined ? {} : { workTypeId }),
  }), [projectId, from, to, workTypeId]);
  const crewLoadQuery = useQ('CREW_LOAD', crewLoadParams, { enabled: selectedTasks.length > 0 && projectId > 0 && canCoordinate });
  const parsedCrewLoad = crewLoadSchema.safeParse(crewLoadQuery.data);
  const crews = parsedCrewLoad.success ? parsedCrewLoad.data : [];
  const totalCrewPages = Math.max(1, Math.ceil(crews.length / crewPageSize));
  const visibleCrews = crews.slice((crewPage - 1) * crewPageSize, crewPage * crewPageSize);
  const selectedCrew = crews.find((crew) => crew.crewId === selectedCrewId) ?? null;

  const singleTask = selectedTasks.length === 1 ? selectedTasks[0] : null;
  const taskDetailQuery = useQ('TASK', { taskId: singleTask?.id ?? 0 }, { enabled: singleTask !== null && canCoordinate });
  const workTypeDetail = workTypeDetailSchema.safeParse(taskDetailQuery.data);

  const assignCommand = useCmd('TASK_ASSIGN', { invalidate: ['TASK_TRACKING', 'TASK', 'CREW_LOAD'] });

  useEffect(() => {
    setCrewPage(1);
  }, [from, to, workTypeId]);

  function toggleTask(task: AssignmentTask) {
    setSelectedTasks((current) => current.some((item) => item.id === task.id)
      ? current.filter((item) => item.id !== task.id)
      : [...current, task]);
    setSelectedCrewId(null);
    setMessage(null);
  }

  function removeTask(taskId: number) {
    setSelectedTasks((current) => current.filter((task) => task.id !== taskId));
    setSelectedCrewId(null);
  }

  async function confirmAssignment() {
    if (selectedCrewId === null || selectedTaskIds.length === 0 || !isActiveProject) return;
    try {
      await assignCommand.mutateAsync({ taskIds: selectedTaskIds, crewId: selectedCrewId });
      setConfirmOpen(false);
      router.replace(`/web/p/${projectId}/tasks` as never);
    } catch (error) {
      setConfirmOpen(false);
      setMessage(error instanceof Error ? error.message : 'Không thể giao Công việc cho Tổ.');
    }
  }

  const crewColumns: DataColumn<CrewLoadRow>[] = [
    {
      key: 'select', label: 'Chọn', width: 70,
      render: (crew) => (
        <Pressable accessibilityRole="radio" accessibilityState={{ checked: crew.crewId === selectedCrewId }} onPress={() => setSelectedCrewId(crew.crewId)} style={styles.radioButton}>
          <Text style={[styles.radioText, crew.crewId === selectedCrewId && styles.radioSelected]}>{crew.crewId === selectedCrewId ? '●' : '○'}</Text>
        </Pressable>
      ),
    },
    { key: 'crew', label: 'Tổ', width: 250, render: (crew) => <Text style={styles.cell}>{crew.code} {crew.name}</Text> },
    { key: 'trade', label: 'Nghề', width: 140, render: (crew) => <Text style={styles.cell}>{crew.tradeName}</Text> },
    { key: 'leader', label: 'Tổ trưởng', width: 200, render: (crew) => <Text style={styles.cell}>{crew.leaderName ?? '—'}</Text> },
    {
      key: 'load', label: `Việc trùng ${shortDate(from)}–${shortDate(to)}`, width: 210,
      render: (crew) => (
        <Pressable accessibilityRole="button" disabled={crew.openTasks.length === 0} onPress={() => setOverlapCrew(crew)} style={styles.loadCell}>
          <Text style={[styles.cell, crew.openTasks.length > 0 && styles.loadLink]}>{crew.openTasks.length}{crew.openTasks.length > 0 ? ' ›' : ''}</Text>
        </Pressable>
      ),
    },
    {
      key: 'status', label: 'Trạng thái Tổ', width: 160,
      render: (crew) => (
        <View style={styles.activePill}><Text style={styles.activePillText}>{CREW_STATUS_LABEL[crew.status]}</Text></View>
      ),
    },
  ];

  const targetTradeName = crews.find((crew) => crew.tradeMatches)?.tradeName;
  const crewHint = targetTradeName
    ? `Chọn một Tổ đang tham gia dự án. Tổ đúng nghề ${targetTradeName} xếp đầu; Tổ khác nghề vẫn chọn được.`
    : 'Chọn một Tổ đang tham gia dự án. Tổ phù hợp nghề được xếp đầu; Tổ khác nghề vẫn chọn được.';
  const assignmentMessage = selectedTasks.length === 1
    ? `Công việc chuyển sang ${TASK_STATUS_LABEL.AWAITING_ACCEPTANCE}. Tổ trưởng ${selectedCrew?.leaderName ?? 'hiện tại'} nhận thông báo.`
    : `${selectedTasks.map((task) => task.code).join(', ')} chuyển sang ${TASK_STATUS_LABEL.AWAITING_ACCEPTANCE}; mỗi Công việc được ghi giao riêng. Tổ trưởng ${selectedCrew?.leaderName ?? 'hiện tại'} nhận thông báo.`;
  const overlapsForDialog = overlapCrew?.openTasks ?? [];
  const overlapColumns: DataColumn<CrewLoadRow['openTasks'][number]>[] = [
    { key: 'task', label: 'Công việc', width: 240, render: (task) => <Text style={styles.cell}>{task.code} {task.name}</Text> },
    { key: 'dates', label: 'Lịch', width: 110, render: (task) => <Text style={styles.cell}>{shortDate(task.plannedStartDate)} – {fmtDate(task.effectiveDueDate)}</Text> },
    { key: 'status', label: 'Trạng thái', width: 282, render: (task) => <TaskStatusChip status={task.status as TaskStatus} /> },
  ];

  const trackingError = trackingQuery.error;
  const crewError = crewLoadQuery.error;

  return (
    <ScrollView contentContainerStyle={[styles.page, narrow && styles.pageNarrow]}>
      <Text style={styles.title}>{SCREEN.name}</Text>

      {message ? <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text> : null}
      {trackingError ? <Text accessibilityRole="alert" style={styles.error}>{trackingError instanceof Error ? trackingError.message : 'Không tải được danh sách Công việc Chưa phân tổ.'}</Text> : null}
      {!isActiveProject ? <Text style={styles.notice}>Chỉ giao Công việc khi dự án Đang thực hiện.</Text> : null}

      <View style={styles.summaryCard}>
        {selectedTasks.length === 0 ? (
          <Text style={styles.muted}>Chưa chọn Công việc Chưa phân tổ để giao.</Text>
        ) : selectedTasks.length === 1 ? (
          <View style={[styles.summaryRow, narrow && styles.summaryRowNarrow]}>
            <Text style={styles.summaryTaskName}>{singleTask?.code} {singleTask?.name}</Text>
            <Text style={[styles.summaryDetails, narrow && styles.summaryDetailsNarrow]}>
              {singleTask ? `${singleTask.areaName} · ${fmtDate(singleTask.plannedStartDate)} – ${fmtDate(singleTask.effectiveDueDate)} · ${quantityLabel(singleTask)}${workTypeDetail.success ? ` · ${workTypeDetail.data.workTypeCode} ${workTypeDetail.data.workTypeName}` : ''}` : ''}
            </Text>
          </View>
        ) : (
          <View style={styles.multiSummary}>
            <Text style={styles.multiTitle}>Giao cùng lúc {selectedTasks.length} Công việc</Text>
            {selectedTasks.map((task) => (
              <View key={task.id} style={styles.multiSummaryRow}>
                <Text style={styles.summaryTaskName}>{task.code} {task.name}</Text>
                <Text style={styles.summaryDetails}>{task.areaName} · {fmtDate(task.plannedStartDate)} – {fmtDate(task.effectiveDueDate)} · {quantityLabel(task)}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel={`Bỏ ${task.code} khỏi danh sách giao`} onPress={() => removeTask(task.id)}>
                  <Text style={styles.removeLink}>Bỏ</Text>
                </Pressable>
              </View>
            ))}
          </View>
        )}
        <Pressable accessibilityRole="button" onPress={() => setTaskPickerOpen(true)}>
          <Text style={styles.addTaskLink}>Thêm Công việc Chưa phân tổ để giao cùng lúc ›</Text>
        </Pressable>
      </View>

      <Text style={styles.helper}>{crewHint}</Text>
      {crewError ? <Text accessibilityRole="alert" style={styles.error}>{crewError instanceof Error ? crewError.message : 'Không tải được tải của các Tổ.'}</Text> : null}
      {selectedTasks.length === 0 ? (
        <View style={styles.emptyLoad}>
          <Text style={styles.muted}>Chọn Công việc để xem danh sách Tổ và tải trong khoảng ngày.</Text>
        </View>
      ) : crewLoadQuery.isLoading ? (
        <Text style={styles.muted}>Đang tải danh sách Tổ…</Text>
      ) : crews.length === 0 ? (
        <View style={styles.emptyLoad}><Text style={styles.muted}>Dự án chưa có Tổ đang tham gia và Hoạt động.</Text></View>
      ) : (
        <View style={styles.tablePanel}>
          <DataTable
            columns={crewColumns}
            rows={visibleCrews}
            tableWidth={1030}
            getRowKey={(crew) => crew.crewId}
            getRowBackgroundColor={(crew) => crew.crewId === selectedCrewId ? color.primaryLight : undefined}
            onRowPress={(crew) => setSelectedCrewId(crew.crewId)}
          />
          <View style={styles.pagination}>
            <Text style={styles.pageSummary}>{`${(crewPage - 1) * crewPageSize + 1}–${Math.min(crewPage * crewPageSize, crews.length)} trên ${crews.length}`}</Text>
            <View style={styles.pageControls}>
              <Button kind="secondary" size="compact" label="‹" disabled={crewPage <= 1} onPress={() => setCrewPage((page) => Math.max(1, page - 1))} />
              <Text style={styles.pageNumber}>{crewPage} / {totalCrewPages}</Text>
              <Button kind="secondary" size="compact" label="›" disabled={crewPage >= totalCrewPages} onPress={() => setCrewPage((page) => Math.min(totalCrewPages, page + 1))} />
            </View>
          </View>
        </View>
      )}

      {crews.length > 0 && selectedTasks.length > 0 ? (
        <Text style={styles.loadNote}>
          Việc trùng: số Công việc chưa Hoàn tất của Tổ có lịch chồng lên {fmtDate(from)}–{fmtDate(to)}; bấm số để xem danh sách. Chỉ để tham khảo, không chặn giao{selectedTasks.length > 1 ? '. Mỗi Công việc vẫn được ghi giao riêng.' : '.'}
        </Text>
      ) : null}

      <View style={styles.actions}>
        <Button kind="secondary" size="compact" label="Quay lại" onPress={() => router.replace(`/web/p/${projectId}/tasks` as never)} />
        <Button
          size="compact"
          label="Giao Tổ"
          disabled={!isActiveProject || selectedTaskIds.length === 0 || selectedCrewId === null || assignCommand.isPending}
          onPress={() => setConfirmOpen(true)}
        />
      </View>

      <Modal transparent visible={taskPickerOpen} animationType="fade" onRequestClose={() => setTaskPickerOpen(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalPanel, styles.taskPickerPanel]}>
            <Text style={styles.modalTitle}>Thêm Công việc Chưa phân tổ</Text>
            <TextInput
              accessibilityLabel="Tìm theo mã hoặc tên Công việc"
              value={taskSearch}
              onChangeText={setTaskSearch}
              placeholder="Tìm theo mã hoặc tên Công việc"
              style={styles.searchInput}
            />
            {trackingQuery.isLoading ? <Text style={styles.muted}>Đang tải danh sách Công việc…</Text> : null}
            {!trackingQuery.isLoading && availableTasks.length === 0 ? <Text style={styles.muted}>Không có Công việc Chưa phân tổ trong khu vực phụ trách.</Text> : null}
            <ScrollView style={styles.taskPickerList}>
              {availableTasks.map((task) => {
                const checked = selectedTaskIds.includes(task.id);
                return (
                  <Pressable
                    key={task.id}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked }}
                    onPress={() => toggleTask(task)}
                    style={styles.taskPickerRow}
                  >
                    <Text style={[styles.checkbox, checked && styles.checkboxChecked]}>{checked ? '☑' : '□'}</Text>
                    <View style={styles.taskPickerText}>
                      <Text style={styles.summaryTaskName}>{task.code} {task.name}</Text>
                      <Text style={styles.summaryDetails}>{task.areaName} · {fmtDate(task.plannedStartDate)} – {fmtDate(task.effectiveDueDate)} · {quantityLabel(task)}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
            <Text style={styles.pageSummary}>{`Đang chọn ${selectedTaskIds.length} trong ${totalUnassigned} Công việc Chưa phân tổ`}</Text>
            <View style={styles.modalActions}>
              <Button kind="secondary" size="compact" label="Quay lại" onPress={() => setTaskPickerOpen(false)} />
              <Button size="compact" label="Thêm Công việc" onPress={() => setTaskPickerOpen(false)} />
            </View>
          </View>
        </View>
      </Modal>

      <Modal transparent visible={confirmOpen} animationType="fade" onRequestClose={() => setConfirmOpen(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.confirmPanel}>
            <Text style={styles.modalTitle}>{`Giao ${selectedTasks.length} Công việc cho ${selectedCrew?.name ?? 'Tổ'}?`}</Text>
            <Text style={styles.confirmMessage}>{assignmentMessage}</Text>
            <View style={styles.confirmActions}>
              <Pressable accessibilityRole="button" onPress={() => setConfirmOpen(false)} style={[styles.confirmButton, styles.confirmSecondary]}>
                <Text style={styles.confirmSecondaryText}>Quay lại</Text>
              </Pressable>
              <Pressable accessibilityRole="button" disabled={assignCommand.isPending} onPress={() => void confirmAssignment()} style={[styles.confirmButton, styles.confirmPrimary, assignCommand.isPending && styles.confirmDisabled]}>
                <Text style={styles.confirmPrimaryText}>{assignCommand.isPending ? 'Đang giao…' : 'Xác nhận'}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <Modal transparent visible={overlapCrew !== null} animationType="fade" onRequestClose={() => setOverlapCrew(null)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalPanel, styles.overlapPanel]}>
            <Text style={styles.modalTitle}>
              {overlapCrew ? `Việc trùng của ${overlapCrew.name} · ${shortDate(from)}–${fmtDate(to)}` : ''}
            </Text>
            <DataTable columns={overlapColumns} rows={overlapsForDialog} tableWidth={632} getRowKey={(task) => task.id} />
            <Text style={styles.muted}>Chỉ để tham khảo; vẫn giao được cho Tổ này.</Text>
            <View style={styles.modalActionsEnd}>
              <Button kind="secondary" size="compact" label="Quay lại" onPress={() => setOverlapCrew(null)} />
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function quantityLabel(task: Pick<TaskCardDto, 'plannedQuantity' | 'unit'>): string {
  if (task.plannedQuantity === null || !task.unit) return 'Chưa khai báo khối lượng';
  return `${fmtNumber(task.plannedQuantity)} ${task.unit}`;
}

function shortDate(value: string): string {
  return fmtDate(value).slice(0, 5);
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, gap: 16, padding: 24, backgroundColor: color.bg },
  pageNarrow: { padding: 16 },
  title: { color: color.text, fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '600' },
  summaryCard: { width: '100%', gap: 8, padding: 16, borderWidth: 1, borderColor: color.border, borderRadius: 8, backgroundColor: color.bg },
  summaryRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  summaryRowNarrow: { flexDirection: 'column' },
  summaryTaskName: { flex: 1, color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  summaryDetails: { color: color.textMuted, fontFamily: font.family, fontSize: 12, lineHeight: 18 },
  summaryDetailsNarrow: { alignSelf: 'stretch' },
  multiSummary: { gap: 8 },
  multiTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  multiSummaryRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  removeLink: { color: color.primary, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  addTaskLink: { color: color.primary, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  helper: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  muted: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  message: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  error: { color: '#991B1B', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  notice: { padding: 12, color: '#92400E', backgroundColor: '#FEF3C7', borderRadius: 8, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  emptyLoad: { minHeight: 96, justifyContent: 'center', padding: 16, borderWidth: 1, borderColor: color.border, borderRadius: 8 },
  tablePanel: { gap: 8 },
  cell: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  radioButton: { minHeight: 28, minWidth: 28, alignItems: 'center', justifyContent: 'center' },
  radioText: { color: color.text, fontSize: 16, lineHeight: 20 },
  radioSelected: { color: color.text },
  loadCell: { minHeight: 28, minWidth: 28, justifyContent: 'center' },
  loadLink: { color: color.primary, fontWeight: '600' },
  activePill: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, backgroundColor: color.status.green[0] },
  activePillText: { color: color.status.green[1], fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '500' },
  pagination: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  pageSummary: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  pageControls: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pageNumber: { minWidth: 52, textAlign: 'center', color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  loadNote: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  modalOverlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: color.overlay },
  modalPanel: { width: '100%', maxWidth: 720, maxHeight: '82%', gap: 16, padding: 20, borderRadius: 12, backgroundColor: color.bg, shadowColor: '#000000', shadowOpacity: 0.18, shadowRadius: 12, shadowOffset: { width: 0, height: 8 } },
  taskPickerPanel: { maxWidth: 720 },
  searchInput: { height: 36, borderWidth: 1, borderColor: color.border, borderRadius: 8, paddingHorizontal: 12, color: color.text, fontFamily: font.family, fontSize: 14, outlineWidth: 0 },
  taskPickerList: { maxHeight: 380, borderTopWidth: 1, borderBottomWidth: 1, borderColor: color.border },
  taskPickerRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 8, borderBottomWidth: 1, borderColor: color.border },
  checkbox: { width: 24, color: color.textMuted, fontSize: 18, lineHeight: 24 },
  checkboxChecked: { color: color.primary },
  taskPickerText: { flex: 1, gap: 2 },
  modalTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 12 },
  modalActionsEnd: { flexDirection: 'row', justifyContent: 'flex-end' },
  confirmPanel: { width: '100%', maxWidth: 480, gap: 16, padding: 20, borderRadius: 12, backgroundColor: color.bg, shadowColor: '#000000', shadowOpacity: 0.18, shadowRadius: 12, shadowOffset: { width: 0, height: 8 } },
  confirmMessage: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  confirmActions: { flexDirection: 'row', gap: 8 },
  confirmButton: { flex: 1, height: 36, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, borderWidth: 1, borderRadius: 8 },
  confirmSecondary: { borderColor: color.border, backgroundColor: color.bg },
  confirmPrimary: { borderColor: color.primary, backgroundColor: color.primary },
  confirmDisabled: { opacity: 0.55 },
  confirmSecondaryText: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  confirmPrimaryText: { color: color.bg, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  overlapPanel: { maxWidth: 720 },
});
