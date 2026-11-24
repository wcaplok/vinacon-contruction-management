// MH-W09 Tổ tham gia dự án
import { useMemo, useRef, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import {
  MESSAGES,
  SCREENS,
  type Blocker,
} from '@vinacon/shared';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { z } from 'zod';
import { ApiClientError } from '../../../../src/api/client';
import { useCmd, useQ } from '../../../../src/api/hooks';
import { useSession } from '../../../../src/session';
import { Button } from '../../../../src/ui/Button';
import { DataTable, type DataColumn } from '../../../../src/ui/DataTable';
import { DateField } from '../../../../src/ui/DateField';
import { Field } from '../../../../src/ui/Field';
import { ConfirmDialog } from '../../../../src/ui/ConfirmDialog';
import { filterProjectCrewCandidates, getEligibleProjectCrews } from '../../../../src/ui/project-crew-selection';
import { ProjectSetupTabs } from '../../../../src/ui/ProjectSetupTabs';
import { RefusalDialog } from '../../../../src/ui/RefusalDialog';
import { SelectField } from '../../../../src/ui/SelectField';
import { StatusChip } from '../../../../src/ui/StatusChip';
import { color, font } from '../../../../src/ui/theme';

const SCREEN = SCREENS.find((screen) => screen.code === 'MH-W09')!;

const projectCrewSchema = z.object({
  projectCrewId: z.number(),
  crewId: z.number(),
  code: z.string(),
  name: z.string(),
  tradeId: z.number().optional(),
  tradeName: z.string(),
  crewStatus: z.string().optional(),
  leaderName: z.string().nullable().optional(),
  leaderPhone: z.string().nullable().optional(),
  joinedOn: z.string(),
  leftOn: z.string().nullable(),
  leaveReason: z.string().nullable().optional(),
  openTaskCount: z.number().optional(),
  taskCount: z.number().optional(),
});

type ProjectCrewRow = z.infer<typeof projectCrewSchema>;

const crewOptionSchema = z.object({
  id: z.number(),
  code: z.string(),
  name: z.string(),
  tradeId: z.number(),
  tradeName: z.string(),
  status: z.string(),
  leaderName: z.string().nullable().optional(),
});

interface RefusalState {
  title: string;
  message: string;
  blockers: Blocker[];
}

function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const [year, month, day] = value.slice(0, 10).split('-');
  return `${day}/${month}/${year}`;
}

export default function ProjectCrewsScreen() {
  const params = useLocalSearchParams<{ projectId: string }>();
  const projectId = Number(params.projectId);
  const { width } = useWindowDimensions();
  const useCrewCards = width < 900;
  const isPhone = width < 640;

  const session = useSession();
  const currentProject = session.me?.projects.find((p) => p.id === projectId);
  const isClosed = currentProject?.status === 'CLOSED';
  const isManager = currentProject?.roles.includes('PROJECT_MANAGER');
  const canEdit = isManager && !isClosed;

  const [includeLeft, setIncludeLeft] = useState(false);
  const addCrewInProgress = useRef(false);
  const [showAddDialog, setShowAddDialog] = useState(false);
  const [confirmAddCrews, setConfirmAddCrews] = useState(false);
  const [isAddingCrews, setIsAddingCrews] = useState(false);
  const [removingCrew, setRemovingCrew] = useState<ProjectCrewRow | null>(null);
  const [refusal, setRefusal] = useState<RefusalState | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  // Form states for Add Crew
  const [selectedCrewIds, setSelectedCrewIds] = useState<number[]>([]);
  const [crewSearch, setCrewSearch] = useState('');
  const [selectedTradeId, setSelectedTradeId] = useState('');
  const [addError, setAddError] = useState<string | null>(null);

  // Form states for Remove Crew
  const [removeReason, setRemoveReason] = useState('');
  const [leftOn, setLeftOn] = useState('');
  const [removeError, setRemoveError] = useState<string | null>(null);

  const projectQuery = useQ('PROJECT', { projectId }, { enabled: Number.isInteger(projectId) && projectId > 0 });
  const projectCrewsQuery = useQ(
    'PROJECT_CREWS',
    includeLeft ? { projectId, includeLeft: true } : { projectId },
    { enabled: Number.isInteger(projectId) && projectId > 0 },
  );
  const crewsQuery = useQ(
    'CREWS',
    { page: 1, pageSize: 200, status: 'ACTIVE' },
    { enabled: Boolean(canEdit && showAddDialog), allPages: true },
  );

  const addCrewCmd = useCmd('PROJECT_CREW_ADD', {
    invalidate: ['PROJECT_CREWS', 'CREWS', 'PROJECT', 'ME'],
  });
  const removeCrewCmd = useCmd('PROJECT_CREW_REMOVE', {
    invalidate: ['PROJECT_CREWS', 'CREWS', 'PROJECT', 'ME'],
  });

  const crewsResult = useMemo(
    () => z.array(projectCrewSchema).safeParse(projectCrewsQuery.data),
    [projectCrewsQuery.data],
  );
  const projectCrews = crewsResult.success ? crewsResult.data : [];

  const activeCrewsRaw = (crewsQuery.data as { items?: unknown[] })?.items;
  const activeCrewsResult = useMemo(
    () => z.array(crewOptionSchema).safeParse(activeCrewsRaw),
    [activeCrewsRaw],
  );
  const availableCrews = activeCrewsResult.success ? activeCrewsResult.data : [];

  const activeInProjectCrewIds = useMemo(
    () => new Set(projectCrews.filter((pc) => pc.leftOn === null).map((pc) => pc.crewId)),
    [projectCrews],
  );

  const selectableCrews = useMemo(
    () => getEligibleProjectCrews(availableCrews, activeInProjectCrewIds),
    [availableCrews, activeInProjectCrewIds],
  );
  const tradeOptions = useMemo(
    () => [
      { value: '', label: 'Tất cả nghề' },
      ...Array.from(new Map(selectableCrews.map((crew) => [crew.tradeId, crew.tradeName])).entries())
        .sort((left, right) => left[1].localeCompare(right[1], 'vi'))
        .map(([id, name]) => ({ value: String(id), label: name })),
    ],
    [selectableCrews],
  );
  const filteredCrews = useMemo(() => {
    return filterProjectCrewCandidates(selectableCrews, crewSearch, selectedTradeId);
  }, [crewSearch, selectableCrews, selectedTradeId]);

  const addConfirmationMessage = `Thêm ${selectedCrewIds.length} Tổ vào dự án ${currentProject?.code ?? 'này'}? Ngày tham gia sẽ được ghi tự động theo ngày thêm.`;

  function toggleCrewSelection(crewId: number) {
    setSelectedCrewIds((current) => current.includes(crewId)
      ? current.filter((id) => id !== crewId)
      : [...current, crewId]);
    setAddError(null);
  }

  function openAddModal() {
    setSelectedCrewIds([]);
    setCrewSearch('');
    setSelectedTradeId('');
    setAddError(null);
    setMessage(null);
    setShowAddDialog(true);
  }

  function openRemoveModal(crew: ProjectCrewRow) {
    setRemovingCrew(crew);
    setRemoveReason('');
    setLeftOn(new Date().toISOString().slice(0, 10));
    setRemoveError(null);
  }

  function requestAddCrews() {
    if (selectedCrewIds.length === 0) {
      setAddError('Vui lòng chọn ít nhất một Tổ');
      return;
    }
    setAddError(null);
    setConfirmAddCrews(true);
  }

  async function handleConfirmAddCrews() {
    if (addCrewInProgress.current || selectedCrewIds.length === 0) return;

    addCrewInProgress.current = true;
    setConfirmAddCrews(false);
    setIsAddingCrews(true);
    setAddError(null);
    const addedCrewIds: number[] = [];
    const failedCrews: Array<{ id: number; code: string; message: string }> = [];

    for (const crewId of selectedCrewIds) {
      const crew = selectableCrews.find((candidate) => candidate.id === crewId);
      if (!crew || activeInProjectCrewIds.has(crewId)) {
        failedCrews.push({ id: crewId, code: crew?.code ?? String(crewId), message: 'Tổ không còn trong danh sách có thể thêm.' });
        continue;
      }

      try {
        await addCrewCmd.mutateAsync({ projectId, crewId });
        addedCrewIds.push(crewId);
      } catch (error) {
        const errorMessage = error instanceof ApiClientError ? error.body.error.message : 'Lỗi máy chủ';
        failedCrews.push({ id: crewId, code: crew.code, message: errorMessage });
      }
    }

    addCrewInProgress.current = false;
    setIsAddingCrews(false);
    if (failedCrews.length > 0) {
      setSelectedCrewIds(failedCrews.map((crew) => crew.id));
      const addedMessage = addedCrewIds.length > 0 ? `Đã thêm ${addedCrewIds.length} Tổ. ` : '';
      const failureMessage = failedCrews.map((crew) => `${crew.code}: ${crew.message}`).join(' ');
      setAddError(`${addedMessage}Chưa thêm được ${failedCrews.length} Tổ. ${failureMessage}`);
      setMessage(null);
      return;
    }

    setShowAddDialog(false);
    setMessage(`Đã thêm ${addedCrewIds.length} Tổ vào dự án`);
  }

  async function handleConfirmRemoveCrew() {
    if (!removingCrew) return;
    const trimmedReason = removeReason.trim();
    if (!trimmedReason) {
      setRemoveError('Rút Tổ phải ghi lý do');
      return;
    }

    try {
      setRemoveError(null);
      await removeCrewCmd.mutateAsync({
        projectCrewId: removingCrew.projectCrewId,
        reason: trimmedReason,
        leftOn: leftOn.trim() || undefined,
      });
      const crewCode = removingCrew.code;
      setRemovingCrew(null);
      setMessage(`Đã rút Tổ ${crewCode} khỏi dự án`);
    } catch (error) {
      if (error instanceof ApiClientError && error.body.error.blockers) {
        const currentCrew = removingCrew;
        setRemovingCrew(null);
        setRefusal({
          title: `Chưa rút được ${currentCrew.code} ${currentCrew.name} khỏi dự án`,
          message: error.body.error.message,
          blockers: error.body.error.blockers,
        });
      } else if (error instanceof ApiClientError) {
        setRemoveError(error.body.error.message);
      } else {
        setRemoveError('Lỗi máy chủ');
      }
    }
  }

  function openBlocker(blocker: Blocker) {
    if (!blocker.screen) return;
    const targetScreen = SCREENS.find((s) => s.code === blocker.screen);
    if (!targetScreen) return;
    const route = targetScreen.route
      .replace('[projectId]', String(projectId))
      .replace('[taskId]', String(blocker.refId ?? ''));
    setRefusal(null);
    router.push(route as never);
  }

  const columns: DataColumn<ProjectCrewRow>[] = [
    {
      key: 'crew',
      label: 'Tổ',
      width: 240,
      render: (c) => (
        <View style={styles.nameCell}>
          <Pressable accessibilityRole="link" onPress={() => router.push(`/web/crews/${c.crewId}` as never)}>
            <Text numberOfLines={1} style={styles.cellText}>{c.code} {c.name}</Text>
          </Pressable>
          {includeLeft && c.leftOn && c.leaveReason ? (
            <Text numberOfLines={1} style={styles.cellMuted}>Lý do rút: {c.leaveReason}</Text>
          ) : !c.leftOn && c.crewStatus === 'INACTIVE' ? (
            <Text numberOfLines={1} style={styles.warnText}>Ngừng hoạt động</Text>
          ) : null}
        </View>
      ),
    },
    {
      key: 'tradeName',
      label: 'Nghề',
      width: 140,
      render: (c) => <Text numberOfLines={1} style={styles.cellText}>{c.tradeName}</Text>,
    },
    {
      key: 'leaderName',
      label: 'Tổ trưởng',
      width: 180,
      render: (c) => <Text numberOfLines={1} style={styles.cellText}>{c.leaderName ?? MESSAGES.EMPTY}</Text>,
    },
    {
      key: 'joinedOn',
      label: includeLeft ? 'Thời gian tham gia' : 'Tham gia từ',
      width: 140,
      render: (c) => (
        <Text numberOfLines={1} style={styles.cellText}>
          {formatDate(c.joinedOn)}{includeLeft ? ` – ${c.leftOn ? formatDate(c.leftOn) : 'Hiện tại'}` : ''}
        </Text>
      ),
    },
    {
      key: 'openTaskCount',
      label: 'Công việc chưa Hoàn tất',
      width: 200,
      render: (c) => <Text numberOfLines={1} style={styles.cellText}>{c.openTaskCount ?? 0}</Text>,
    },
    {
      key: 'actions',
      label: 'Thao tác',
      width: 120,
      render: (c) => canEdit && c.leftOn === null
        ? <Pressable accessibilityRole="button" onPress={() => openRemoveModal(c)}><Text style={styles.linkText}>Rút Tổ</Text></Pressable>
        : null,
    },
  ];

  if (!Number.isInteger(projectId) || projectId < 1) {
    return (
      <View style={styles.page}>
        <Text accessibilityRole="alert" style={styles.error}>
          Mã dự án không hợp lệ.
        </Text>
      </View>
    );
  }

  if (projectCrewsQuery.isLoading || projectQuery.isLoading) {
    return (
      <View style={styles.page}>
        <Text style={styles.muted}>Đang tải danh sách Tổ tham gia dự án…</Text>
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.page}>
      {/* Header */}
      <View style={[styles.heading, isPhone && styles.headingPhone]}>
          <Text style={styles.title}>{SCREEN.name}</Text>
          <View style={styles.headingActions}>
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: includeLeft }}
              onPress={() => setIncludeLeft((prev) => !prev)}
              style={styles.historyToggle}
            >
              <View style={[styles.checkboxBox, includeLeft && styles.checkboxBoxChecked]}>
                {includeLeft ? <Text style={styles.checkboxCheckMark}>✓</Text> : null}
              </View>
              <Text style={styles.historyToggleText}>Hiện cả Tổ đã rút khỏi dự án</Text>
            </Pressable>
            {canEdit ? <Button size="compact" kind="primary" label="Chọn Tổ" onPress={openAddModal} /> : null}
          </View>
      </View>

      {isClosed ? (
        <Text accessibilityRole="alert" style={styles.warnBanner}>
          Dự án Đã kết thúc chỉ còn để xem và tra cứu.
        </Text>
      ) : null}

      {message ? (
        <Text accessibilityLiveRegion="polite" style={styles.success}>
          {message}
        </Text>
      ) : null}

        <ProjectSetupTabs projectId={projectId} activeCode="MH-W09" />

      {/* Content: Cards or DataTable */}
      {useCrewCards ? (
        <View style={styles.cardList}>
          {projectCrews.length ? (
            projectCrews.map((c) => {
              const isLeft = c.leftOn !== null;
              return (
                <View key={c.projectCrewId} style={styles.card}>
                  <View style={styles.cardHeader}>
                    <Pressable
                      accessibilityRole="link"
                      onPress={() => router.push(`/web/crews/${c.crewId}` as never)}
                    >
                      <Text style={styles.cardTitle}>
                        {c.code} · {c.name}
                      </Text>
                    </Pressable>
                    <View style={styles.statusCell}>
                      <StatusChip
                        label={isLeft ? 'Đã rút' : 'Đang tham gia'}
                        colorName={isLeft ? 'gray' : 'green'}
                      />
                      {!isLeft && c.crewStatus === 'INACTIVE' ? (
                        <Text style={styles.warnText}>Ngừng hoạt động</Text>
                      ) : null}
                    </View>
                  </View>

                  <View style={styles.cardDetails}>
                    <Text style={styles.cardDetailText}>
                      <Text style={styles.detailLabel}>Nghề: </Text>
                      {c.tradeName}
                    </Text>
                    <Text style={styles.cardDetailText}>
                      <Text style={styles.detailLabel}>Tổ trưởng: </Text>
                      {c.leaderName ?? MESSAGES.EMPTY}
                      {c.leaderPhone ? ` (${c.leaderPhone})` : ''}
                    </Text>
                    <Text style={styles.cardDetailText}>
                      <Text style={styles.detailLabel}>Công việc mở: </Text>
                      {c.openTaskCount ?? 0} mở / {c.taskCount ?? 0} việc
                    </Text>
                    <Text style={styles.cardDetailText}>
                      <Text style={styles.detailLabel}>Thời gian: </Text>
                      {formatDate(c.joinedOn)} – {c.leftOn ? formatDate(c.leftOn) : 'Hiện tại'}
                    </Text>
                    {c.leaveReason ? (
                      <Text style={styles.cardDetailText}>
                        <Text style={styles.detailLabel}>Lý do rút: </Text>
                        {c.leaveReason}
                      </Text>
                    ) : null}
                  </View>

                  <View style={[styles.actionButtons, styles.cardActions]}>
                    <Pressable
                      accessibilityRole="link"
                      onPress={() => router.push(`/web/crews/${c.crewId}` as never)}
                      style={styles.actionLink}
                    >
                      <Text style={styles.linkText}>Hồ sơ Tổ</Text>
                    </Pressable>
                    {canEdit && !isLeft ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => openRemoveModal(c)}
                        style={styles.actionLink}
                      >
                        <Text style={styles.linkText}>Rút Tổ</Text>
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              );
            })
          ) : (
            <View style={styles.cardEmpty}>
              <Text style={styles.emptyText}>Chưa có Tổ nào tham gia dự án.</Text>
            </View>
          )}
        </View>
      ) : (
          <DataTable
            columns={columns}
            rows={projectCrews}
            tableWidth={1020}
            emptyLabel="Chưa có Tổ nào tham gia dự án."
            getRowKey={(row) => row.projectCrewId}
          />
      )}

      {/* Modal 1: Chọn Tổ vào dự án */}
      <Modal transparent visible={showAddDialog} animationType="fade" onRequestClose={() => setShowAddDialog(false)}>
        <View style={styles.overlay}>
          <View style={[styles.dialog, isPhone && styles.dialogPhone]}>
            <Text style={styles.dialogTitle}>Chọn Tổ vào dự án</Text>

            <ScrollView style={styles.formScroll} contentContainerStyle={styles.formFields} keyboardShouldPersistTaps="handled">
              {addError ? (
                <Text accessibilityRole="alert" style={styles.error}>
                  {addError}
                </Text>
              ) : null}

              <Field
                label="Tìm Tổ"
                value={crewSearch}
                onChangeText={setCrewSearch}
                placeholder="Tìm theo mã hoặc tên Tổ"
                autoCapitalize="none"
              />

              <SelectField
                label="Lọc theo nghề"
                value={selectedTradeId}
                options={tradeOptions}
                onChange={setSelectedTradeId}
                searchable
                placeholder="Chọn nghề"
              />

              {crewsQuery.isLoading ? (
                <Text style={styles.muted}>Đang tải danh sách Tổ Hoạt động…</Text>
              ) : crewsQuery.isError ? (
                <Text accessibilityRole="alert" style={styles.error}>Không tải được danh sách Tổ. Vui lòng thử lại.</Text>
              ) : filteredCrews.length > 0 ? filteredCrews.map((crew) => {
                const checked = selectedCrewIds.includes(crew.id);
                return (
                  <Pressable
                    key={crew.id}
                    accessibilityRole="checkbox"
                    accessibilityLabel={`${crew.code} ${crew.name}, nghề ${crew.tradeName}${crew.leaderName ? `, Tổ trưởng ${crew.leaderName}` : ''}`}
                    accessibilityState={{ checked }}
                    onPress={() => toggleCrewSelection(crew.id)}
                    style={[styles.crewChoiceRow, checked && styles.crewChoiceRowSelected]}
                  >
                    <View style={[styles.checkboxBox, checked && styles.checkboxBoxChecked]}>
                      {checked ? <Text style={styles.checkboxCheckMark}>✓</Text> : null}
                    </View>
                    <View style={styles.crewChoiceDetails}>
                      <Text style={styles.crewChoiceTitle}>{crew.code} · {crew.name}</Text>
                      <Text style={styles.cellMuted}>Nghề: {crew.tradeName}</Text>
                      <Text style={styles.cellMuted}>Tổ trưởng: {crew.leaderName ?? MESSAGES.EMPTY}</Text>
                    </View>
                  </Pressable>
                );
              }) : (
                <Text style={styles.emptyText}>
                  {selectableCrews.length === 0 ? 'Không còn Tổ Hoạt động nào có thể thêm vào dự án.' : 'Không có Tổ phù hợp với nội dung tìm kiếm và bộ lọc.'}
                </Text>
              )}

              <Text style={styles.dialogNote}>
                Chỉ liệt kê các Tổ đang Hoạt động chưa tham gia dự án này. Tổ có thể tham gia dự án khác. Ngày tham gia được ghi tự động khi thêm. Sau khi chọn, Tổ trưởng thấy dự án trên ứng dụng điện thoại và Điều phối viên giao được Công việc cho Tổ.
              </Text>
            </ScrollView>

            <View style={styles.dialogActions}>
              <Button kind="secondary" label="Quay lại" disabled={isAddingCrews} onPress={() => setShowAddDialog(false)} />
              <Button
                kind={selectedCrewIds.length > 0 && !isAddingCrews ? 'primary' : 'disabled'}
                label={isAddingCrews ? 'Đang thêm…' : `Thêm vào dự án${selectedCrewIds.length ? ` (${selectedCrewIds.length})` : ''}`}
                disabled={selectedCrewIds.length === 0 || isAddingCrews}
                onPress={requestAddCrews}
              />
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal 2: Rút Tổ khỏi dự án */}
      <Modal transparent visible={Boolean(removingCrew)} animationType="fade" onRequestClose={() => setRemovingCrew(null)}>
        <View style={styles.overlay}>
          <View style={[styles.dialog, isPhone && styles.dialogPhone]}>
            <Text style={styles.dialogTitle}>
              Rút Tổ {removingCrew?.code} {removingCrew?.name} khỏi dự án?
            </Text>

            <ScrollView style={styles.formScroll} contentContainerStyle={styles.formFields} keyboardShouldPersistTaps="handled">
              {removeError ? (
                <Text accessibilityRole="alert" style={styles.error}>
                  {removeError}
                </Text>
              ) : null}

              <Field
                label="Lý do rút Tổ"
                required
                maxLength={255}
                value={removeReason}
                onChangeText={setRemoveReason}
                placeholder="Nhập lý do rút Tổ (bắt buộc, tối đa 255 ký tự)"
                multiline
                style={styles.textArea}
              />

              <DateField
                label="Ngày rút"
                value={leftOn}
                onChangeText={setLeftOn}
                placeholder="Chọn ngày"
                size="compact"
              />

              <Text style={styles.dialogNote}>
                Chỉ rút được khi mọi Công việc của Tổ trong dự án đều đã Hoàn tất hoặc Đã hủy. Dữ liệu đã thực hiện của Tổ trong dự án được giữ nguyên.
              </Text>
            </ScrollView>

            <View style={styles.dialogActions}>
              <Button kind="secondary" label="Quay lại" onPress={() => setRemovingCrew(null)} />
              <Button
                kind={removeReason.trim() ? 'primary' : 'disabled'}
                label="Rút Tổ"
                disabled={!removeReason.trim() || removeCrewCmd.isPending}
                onPress={handleConfirmRemoveCrew}
              />
            </View>
          </View>
        </View>
      </Modal>

      <ConfirmDialog
        visible={confirmAddCrews}
        title="Xác nhận thêm Tổ"
        message={addConfirmationMessage}
        confirmLabel={`Thêm ${selectedCrewIds.length} Tổ`}
        onCancel={() => setConfirmAddCrews(false)}
        onConfirm={handleConfirmAddCrews}
      />

      {/* Refusal Dialog: Khi rút Tổ bị BLOCKED vì còn Công việc mở */}
      <RefusalDialog
        visible={Boolean(refusal)}
        title={refusal?.title}
        message={refusal?.message ?? ''}
        blockers={refusal?.blockers}
        closeLabel="Quay lại"
        onClose={() => setRefusal(null)}
        onOpenBlocker={openBlocker}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, width: '100%', gap: 16, paddingBottom: 48, backgroundColor: color.bg },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16 },
  headingPhone: { alignItems: 'flex-start', flexDirection: 'column' },
    headingActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 12, flexWrap: 'wrap' },
    historyToggle: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    historyToggleText: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  titleGroup: { flex: 1, gap: 2 },
  title: { color: color.text, fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '600' },
  subtitle: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  success: { color: '#166534', fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '500' },
  error: { color: '#DC2626', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  muted: { color: color.textMuted, fontFamily: font.family, fontSize: 14 },
  warnBanner: { color: '#92400E', backgroundColor: '#FEF3C7', padding: 12, borderRadius: 8, fontSize: 14 },
  warnText: { color: '#991B1B', fontSize: 12, fontWeight: '500' },

  tabs: { borderBottomWidth: 1, borderColor: color.border },
  tabList: { flexDirection: 'row', gap: 4 },
  tab: { paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabActive: { borderBottomColor: color.primary },
  tabText: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  tabTextActive: { color: color.primary, fontWeight: '600' },

  filterRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 },
  checkboxRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  checkboxBox: {
    width: 18,
    height: 18,
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.bg,
  },
  checkboxBoxChecked: { backgroundColor: color.primary, borderColor: color.primary },
  checkboxCheckMark: { color: '#fff', fontSize: 12, fontWeight: '700' },
  checkboxLabel: { color: color.text, fontFamily: font.family, fontSize: 14 },
  crewChoiceRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: 8,
    backgroundColor: color.bg,
  },
  crewChoiceRowSelected: { borderColor: color.primary, backgroundColor: '#EFF6FF' },
  crewChoiceDetails: { flex: 1, minWidth: 0, gap: 3 },
  crewChoiceTitle: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  hintText: { color: color.textMuted, fontSize: 13 },

  tableFrame: {
    width: '100%',
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: color.bg,
  },
  nameCell: { gap: 2 },
  cellBold: { color: color.text, fontFamily: font.family, fontSize: 14, fontWeight: '600' },
  linkBold: { color: color.primary, fontFamily: font.family, fontSize: 14, fontWeight: '600' },
  cellText: { color: color.text, fontFamily: font.family, fontSize: 14 },
  cellMuted: { color: color.textMuted, fontFamily: font.family, fontSize: 12 },
  statusCell: { gap: 4, alignItems: 'flex-start' },

  actionButtons: { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  actionLink: { paddingVertical: 4 },
    linkText: { color: color.primary, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '400' },
  linkDangerText: { color: '#DC2626', fontFamily: font.family, fontSize: 14, fontWeight: '500' },

  cardList: { gap: 12 },
  card: {
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: 8,
    padding: 16,
    backgroundColor: color.bg,
    gap: 10,
  },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  cardTitle: { color: color.primary, fontFamily: font.family, fontSize: 16, fontWeight: '600' },
  cardDetails: { gap: 6 },
  cardDetailText: { color: color.text, fontFamily: font.family, fontSize: 14 },
  detailLabel: { color: color.textMuted, fontWeight: '500' },
  cardActions: { marginTop: 4, paddingTop: 8, borderTopWidth: 1, borderTopColor: color.border },
  cardEmpty: { padding: 32, alignItems: 'center', backgroundColor: color.bgMuted, borderRadius: 8 },
  emptyText: { color: color.textMuted, fontSize: 14 },

  footerNote: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 18, marginTop: 8 },

  overlay: {
    flex: 1,
    backgroundColor: color.overlay,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  dialog: {
    width: '100%',
    maxWidth: 520,
    maxHeight: '90%',
    backgroundColor: color.bg,
    borderRadius: 12,
    padding: 24,
    gap: 16,
  },
  dialogPhone: { maxWidth: '100%', padding: 16 },
  dialogTitle: { color: color.text, fontFamily: font.family, fontSize: 18, fontWeight: '600' },
  formScroll: { maxHeight: 400 },
  formFields: { gap: 14 },
  dialogNote: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 18 },
  dialogActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 12, marginTop: 8 },
  textArea: { minHeight: 72, textAlignVertical: 'top' },
});
