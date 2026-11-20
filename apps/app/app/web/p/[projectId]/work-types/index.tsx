// MH-W11 Loại công việc
import { useMemo, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { CATALOG_STATUS_LABEL, CATALOG_STATUSES, SCREENS, type CatalogStatus } from '@vinacon/shared';
import { Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { z } from 'zod';
import { useCmd, useQ } from '../../../../../src/api/hooks';
import { useSession } from '../../../../../src/session';
import { Button } from '../../../../../src/ui/Button';
import { ConfirmDialog } from '../../../../../src/ui/ConfirmDialog';
import { DataTable, type DataColumn } from '../../../../../src/ui/DataTable';
import { Field } from '../../../../../src/ui/Field';
import { RefusalDialog } from '../../../../../src/ui/RefusalDialog';
import { SelectField, type SelectOption } from '../../../../../src/ui/SelectField';
import { StatusChip } from '../../../../../src/ui/StatusChip';
import { color, font } from '../../../../../src/ui/theme';

const SCREEN = SCREENS.find((screen) => screen.code === 'MH-W11')!;

const catalogVersionSchema = z.object({
  id: z.number(),
  status: z.enum(CATALOG_STATUSES),
  versionNo: z.number(),
});

const workTypeSchema = z.object({
  id: z.number(),
  code: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  tradeId: z.number().nullable(),
  isActive: z.boolean(),
  effectiveVersionId: z.number().nullable(),
  effectiveVersionNo: z.number().nullable(),
  openVersion: catalogVersionSchema.nullable(),
  taskCount: z.number(),
  canDelete: z.boolean(),
});

const tradesSchema = z.array(z.object({ id: z.number(), name: z.string() }));
const sourcesSchema = z.array(z.object({
  workTypeId: z.number(),
  projectCode: z.string(),
  code: z.string(),
  name: z.string(),
  effectiveVersionNo: z.number(),
}));

type WorkType = z.infer<typeof workTypeSchema>;
type CatalogSource = z.infer<typeof sourcesSchema>[number];
type ModalMode = 'create' | { kind: 'edit'; workType: WorkType };
type ConfirmState =
  | { action: 'deactivate' | 'activate'; workType: WorkType }
  | { action: 'delete'; workType: WorkType };
type StatusFilter = 'ALL' | 'NONE' | CatalogStatus;

const statusOptions: SelectOption[] = [
  { value: 'ALL', label: 'Tất cả' },
  ...(['EFFECTIVE', 'DRAFT', 'PENDING'] satisfies CatalogStatus[]).map((status) => ({
    value: status,
    label: CATALOG_STATUS_LABEL[status],
  })),
  { value: 'NONE', label: 'Chưa có danh mục' },
];

function statusColor(status: CatalogStatus): 'green' | 'yellow' | 'blue' | 'gray' {
  if (status === 'EFFECTIVE') return 'green';
  if (status === 'DRAFT') return 'yellow';
  if (status === 'PENDING') return 'blue';
  return 'gray';
}

function statusLabel(status: CatalogStatus, versionNo: number): string {
  return `Phiên bản ${versionNo} · ${CATALOG_STATUS_LABEL[status]}`;
}

export default function WorkTypesScreen() {
  const params = useLocalSearchParams<{ projectId: string }>();
  const projectId = Number(params.projectId);
  const { width } = useWindowDimensions();
  const isNarrow = width < 720;
  const session = useSession();
  const project = session.me?.projects.find((item) => item.id === projectId);
  const isClosed = project?.status === 'CLOSED';
  const canView = Boolean(project?.roles.some((role) => role === 'QC' || role === 'PROJECT_MANAGER'));
  const canEdit = Boolean(project?.roles.includes('QC')) && !isClosed;

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [tradeFilter, setTradeFilter] = useState('ALL');
  const [page, setPage] = useState(0);
  const [modalMode, setModalMode] = useState<ModalMode | null>(null);
  const [showCopy, setShowCopy] = useState(false);
  const [selectedSourceId, setSelectedSourceId] = useState('');
  const [formValues, setFormValues] = useState({ code: '', name: '', tradeId: '', description: '' });
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [refusalMessage, setRefusalMessage] = useState<string | null>(null);

  const workTypesQuery = useQ('WORK_TYPES', { projectId }, { enabled: Number.isInteger(projectId) && projectId > 0 && canView });
  const tradesQuery = useQ('TRADES', {}, { enabled: Number.isInteger(projectId) && projectId > 0 && canView });
  const sourcesQuery = useQ('CATALOG_SOURCES', { excludeProjectId: projectId }, {
    enabled: showCopy && canEdit && Number.isInteger(projectId) && projectId > 0,
  });
  const createWorkType = useCmd('WORK_TYPE_CREATE', { invalidate: ['WORK_TYPES'] });
  const updateWorkType = useCmd('WORK_TYPE_UPDATE', { invalidate: ['WORK_TYPES'] });
  const copyWorkType = useCmd('WORK_TYPE_COPY', { invalidate: ['WORK_TYPES', 'CATALOG_SOURCES'] });
  const setWorkTypeActive = useCmd('WORK_TYPE_SET_ACTIVE', { invalidate: ['WORK_TYPES'] });
  const deleteWorkType = useCmd('WORK_TYPE_DELETE', { invalidate: ['WORK_TYPES'] });

  const parsedWorkTypes = workTypeSchema.array().safeParse(workTypesQuery.data ?? []);
  const parsedTrades = tradesSchema.safeParse(tradesQuery.data ?? []);
  const parsedSources = sourcesSchema.safeParse(sourcesQuery.data ?? []);
  const workTypes = parsedWorkTypes.success ? parsedWorkTypes.data : [];
  const trades = parsedTrades.success ? parsedTrades.data : [];
  const tradeNameById = useMemo(() => new Map(trades.map((trade) => [trade.id, trade.name])), [trades]);

  const filteredWorkTypes = useMemo(() => workTypes.filter((workType) => {
    const matchesTrade = tradeFilter === 'ALL' || String(workType.tradeId ?? '') === tradeFilter;
    const hasEffective = workType.effectiveVersionId !== null;
    const statuses: CatalogStatus[] = [
      ...(hasEffective ? ['EFFECTIVE' as const] : []),
      ...(workType.openVersion ? [workType.openVersion.status] : []),
    ];
    const matchesStatus = statusFilter === 'ALL'
      || (statusFilter === 'NONE' ? statuses.length === 0 : statuses.includes(statusFilter));
    return matchesTrade && matchesStatus;
  }), [workTypes, tradeFilter, statusFilter]);

  const pageSize = 10;
  const pageCount = Math.max(1, Math.ceil(filteredWorkTypes.length / pageSize));
  const firstRow = filteredWorkTypes.length === 0 ? 0 : page * pageSize + 1;
  const lastRow = Math.min((page + 1) * pageSize, filteredWorkTypes.length);
  const tradeOptions: SelectOption[] = [
    { value: 'ALL', label: 'Tất cả' },
    ...trades.map((trade) => ({ value: String(trade.id), label: trade.name })),
  ];

  function openCreate() {
    setFormValues({ code: '', name: '', tradeId: '', description: '' });
    setFormError(null);
    setModalMode('create');
  }

  function openEdit(workType: WorkType) {
    setFormValues({
      code: workType.code,
      name: workType.name,
      tradeId: workType.tradeId === null ? '' : String(workType.tradeId),
      description: workType.description ?? '',
    });
    setFormError(null);
    setModalMode({ kind: 'edit', workType });
  }

  function openCopy() {
    setSelectedSourceId('');
    setShowCopy(true);
    setMessage(null);
  }

  function showError(error: unknown, fallback: string) {
    setMessage(error instanceof Error ? error.message : fallback);
  }

  async function saveWorkType() {
    const code = formValues.code.trim().toUpperCase();
    const name = formValues.name.trim();
    const description = formValues.description.trim();
    if (modalMode === 'create' && code.length === 0) {
      setFormError('Bắt buộc nhập mã Loại công việc.');
      return;
    }
    if (name.length === 0) {
      setFormError('Bắt buộc nhập tên Loại công việc.');
      return;
    }
    if (code.length > 20 || name.length > 200 || description.length > 4000) {
      setFormError('Mã tối đa 20 ký tự, tên tối đa 200 ký tự và mô tả tối đa 4.000 ký tự.');
      return;
    }

    setFormError(null);
    setMessage(null);
    try {
      if (modalMode === 'create') {
        await createWorkType.mutateAsync({
          projectId,
          code,
          name,
          ...(formValues.tradeId ? { tradeId: Number(formValues.tradeId) } : {}),
          ...(description ? { description } : {}),
        });
        setPage(0);
        setMessage('Đã tạo Loại công việc.');
      } else if (modalMode) {
        await updateWorkType.mutateAsync({
          workTypeId: modalMode.workType.id,
          name,
          tradeId: formValues.tradeId ? Number(formValues.tradeId) : null,
          description,
        });
        setMessage('Đã cập nhật Loại công việc.');
      }
      setModalMode(null);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Không thể lưu Loại công việc.');
    }
  }

  async function confirmAction() {
    if (!confirmState) return;
    setMessage(null);
    try {
      if (confirmState.action === 'deactivate') {
        await setWorkTypeActive.mutateAsync({ workTypeId: confirmState.workType.id, active: false });
        setMessage('Đã ngừng dùng Loại công việc.');
      } else if (confirmState.action === 'activate') {
        await setWorkTypeActive.mutateAsync({ workTypeId: confirmState.workType.id, active: true });
        setMessage('Đã dùng lại Loại công việc.');
      } else {
        await deleteWorkType.mutateAsync({ workTypeId: confirmState.workType.id });
          setPage(0);
        setMessage('Đã xóa Loại công việc.');
      }
      setConfirmState(null);
    } catch (error) {
      const text = error instanceof Error ? error.message : 'Không thể thực hiện thao tác.';
      setConfirmState(null);
      if (confirmState.action === 'delete') setRefusalMessage(text);
      else showError(error, 'Không thể cập nhật trạng thái Loại công việc.');
    }
  }

  async function submitCopy() {
    const sourceWorkTypeId = Number(selectedSourceId);
    if (!Number.isInteger(sourceWorkTypeId) || sourceWorkTypeId < 1) return;
    setMessage(null);
    try {
      await copyWorkType.mutateAsync({ projectId, sourceWorkTypeId });
        setPage(0);
      setShowCopy(false);
      setMessage('Đã sao chép Loại công việc và tạo bản Nháp danh mục.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Không thể sao chép Loại công việc.');
    }
  }

  const columns: DataColumn<WorkType>[] = [
    {
      key: 'code',
      label: 'Mã',
      width: 90,
      sortValue: (row) => row.code,
      render: (workType) => <Text numberOfLines={1} style={styles.cellText}>{workType.code}</Text>,
    },
    {
      key: 'name',
      label: 'Tên',
      width: 200,
      sortValue: (row) => row.name,
      render: (workType) => <Text numberOfLines={1} style={styles.cellText}>{workType.name}</Text>,
    },
    {
      key: 'trade',
      label: 'Nghề',
      width: 110,
      sortValue: (row) => row.tradeId === null ? null : tradeNameById.get(row.tradeId),
      render: (workType) => <Text numberOfLines={1} style={styles.cellText}>{workType.tradeId === null ? '—' : tradeNameById.get(workType.tradeId) ?? '—'}</Text>,
    },
    {
      key: 'catalog',
      label: 'Danh mục',
      width: 220,
      sortValue: (row) => row.openVersion
        ? statusLabel(row.openVersion.status, row.openVersion.versionNo)
        : row.effectiveVersionNo === null ? null : statusLabel('EFFECTIVE', row.effectiveVersionNo),
      render: (workType) => {
        const hasEffective = workType.effectiveVersionId !== null;
        if (!hasEffective && !workType.openVersion) return <Text style={styles.muted}>Chưa có danh mục</Text>;
        return (
          <View style={styles.catalogCell}>
            {hasEffective && workType.effectiveVersionNo !== null ? (
                <StatusChip label={statusLabel('EFFECTIVE', workType.effectiveVersionNo)} colorName="green" textStyle={styles.catalogChipText} />
            ) : null}
            {workType.openVersion ? (
              <StatusChip
                label={statusLabel(workType.openVersion.status, workType.openVersion.versionNo)}
                colorName={statusColor(workType.openVersion.status)}
                  textStyle={styles.catalogChipText}
              />
            ) : null}
          </View>
        );
      },
    },
    {
      key: 'taskCount',
      label: 'Số Công việc',
      width: 110,
      sortValue: (row) => row.taskCount,
      render: (workType) => <Text style={styles.cellText}>{workType.taskCount}</Text>,
    },
    {
      key: 'actions',
      label: 'Thao tác',
      width: 370,
        render: (workType) => canView ? (
        <View style={styles.actionsCell}>
            {canEdit ? <Pressable accessibilityRole="button" onPress={() => openEdit(workType)}><Text style={styles.actionText}>Sửa</Text></Pressable> : null}
            <Pressable
              accessibilityRole="link"
              accessibilityLabel={`${canEdit ? 'Quản lý' : 'Xem'} danh mục chất lượng ${workType.code}`}
              onPress={() => router.push(`/web/p/${projectId}/work-types/${workType.id}` as never)}
            >
              <Text style={styles.actionText}>{canEdit ? 'Quản lý danh mục' : 'Xem danh mục'}</Text>
            </Pressable>
            {canEdit ? (workType.isActive ? (
              <Pressable accessibilityRole="button" onPress={() => setConfirmState({ action: 'deactivate', workType })}><Text style={styles.actionText}>Ngừng dùng</Text></Pressable>
            ) : (
              <Pressable accessibilityRole="button" onPress={() => setConfirmState({ action: 'activate', workType })}><Text style={styles.actionText}>Dùng lại</Text></Pressable>
            )) : null}
            {canEdit && workType.canDelete ? (
              <Pressable accessibilityRole="button" onPress={() => setConfirmState({ action: 'delete', workType })}><Text style={styles.actionText}>Xóa</Text></Pressable>
            ) : null}
        </View>
      ) : <Text style={styles.muted}>—</Text>,
    },
  ];

  if (!Number.isInteger(projectId) || projectId < 1) {
    return <View style={styles.page}><Text accessibilityRole="alert" style={styles.error}>Mã dự án không hợp lệ.</Text></View>;
  }
  if (!canView) {
    return <View style={styles.page}><Text accessibilityRole="alert" style={styles.error}>Bạn không có quyền xem Loại công việc của dự án này.</Text></View>;
  }
  if (workTypesQuery.isLoading || tradesQuery.isLoading) {
    return <View style={styles.page}><Text style={styles.muted}>Đang tải Loại công việc…</Text></View>;
  }
  if (workTypesQuery.error || tradesQuery.error || !parsedWorkTypes.success || !parsedTrades.success) {
    const error = workTypesQuery.error ?? tradesQuery.error;
    return <View style={styles.page}><Text accessibilityRole="alert" style={styles.error}>{error instanceof Error ? error.message : 'Không tải được Loại công việc.'}</Text></View>;
  }

  const confirmation = confirmState ? {
    title: confirmState.action === 'delete'
      ? `Xóa Loại công việc ${confirmState.workType.code} ${confirmState.workType.name}?`
      : `${confirmState.action === 'deactivate' ? 'Ngừng dùng' : 'Dùng lại'} Loại công việc ${confirmState.workType.code} ${confirmState.workType.name}?`,
    message: confirmState.action === 'delete'
      ? 'Loại công việc chưa có Công việc và chưa có phiên bản danh mục đã gửi hoặc ban hành. Bản Nháp liên quan sẽ được xóa.'
      : confirmState.action === 'deactivate'
        ? 'Loại công việc sẽ không được chọn khi lập Công việc mới. Các Công việc đã lập giữ nguyên.'
        : 'Loại công việc sẽ được chọn lại khi lập Công việc mới.',
  } : null;
  const copySources = parsedSources.success ? parsedSources.data : [];
  const sourceOptions: SelectOption[] = copySources.map((source: CatalogSource) => ({
    value: String(source.workTypeId),
    label: `${source.projectCode} · ${source.code} · ${source.name} · Phiên bản ${source.effectiveVersionNo}`,
  }));

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={[styles.heading, isNarrow && styles.headingNarrow]}>
        <Text style={styles.title}>{SCREEN.name}</Text>
        <View style={[styles.headingActions, isNarrow && styles.headingActionsNarrow]}>
          {canEdit ? <Button size="compact" kind="secondary" label="Sao chép từ dự án khác" onPress={openCopy} /> : null}
          {canEdit ? <Button size="compact" label="Tạo Loại công việc" onPress={openCreate} /> : null}
        </View>
        </View>

      {message ? <Text accessibilityLiveRegion="polite" style={styles.success}>{message}</Text> : null}
      {isClosed ? <Text style={styles.notice}>Dự án Đã kết thúc chỉ còn để xem và tra cứu.</Text> : null}

      <View style={[styles.filters, isNarrow && styles.filtersNarrow]}>
        <SelectField
          label="Trạng thái phiên bản"
          value={statusFilter}
          options={statusOptions} allOptionValue="ALL"
          onChange={(value) => { setStatusFilter(value as StatusFilter); setPage(0); }}
          style={styles.filterInput}
        />
        <SelectField
          label="Nghề"
          value={tradeFilter}
          options={tradeOptions} allOptionValue="ALL"
          onChange={(value) => { setTradeFilter(value); setPage(0); }}
          style={styles.filterInput}
        />
      </View>

      <View style={styles.tableSection}>
        <DataTable
          columns={columns}
          rows={filteredWorkTypes}
          pagination={{ page: page + 1, pageSize, onSort: () => setPage(0) }}
          tableWidth={1100}
          getRowKey={(workType) => workType.id}
          emptyLabel="Không có Loại công việc phù hợp."
        />

        <View style={[styles.pagination, isNarrow && styles.paginationNarrow]}>
          <Text style={styles.paginationText}>
            {filteredWorkTypes.length === 0 ? '0' : `${firstRow}–${lastRow}`} trên {filteredWorkTypes.length}
          </Text>
          <View style={styles.paginationActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Trang trước"
              accessibilityState={{ disabled: page === 0 }}
              disabled={page === 0}
              onPress={() => setPage((value) => Math.max(0, value - 1))}
            >
              <Text style={[styles.pageButtonText, page === 0 && styles.pageButtonDisabled]}>‹ Trước</Text>
            </Pressable>
            <Text style={styles.paginationText}>Trang {page + 1}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Trang sau"
              accessibilityState={{ disabled: page + 1 >= pageCount }}
              disabled={page + 1 >= pageCount}
              onPress={() => setPage((value) => Math.min(pageCount - 1, value + 1))}
            >
              <Text style={[styles.pageButtonText, page + 1 >= pageCount && styles.pageButtonDisabled]}>Sau ›</Text>
            </Pressable>
          </View>
        </View>
      </View>

      <Text style={styles.helperText}>
        Chỉ Loại công việc đang dùng và có danh mục Hiệu lực mới chọn được khi lập Công việc.{' '}
        Ngừng dùng thì không chọn được khi lập Công việc mới, Công việc đã lập giữ nguyên; Dùng lại thì chọn được lại.{' '}
        Xóa chỉ có ở loại chưa có Công việc và chưa có phiên bản ban hành. Mã không sửa được.
      </Text>

      <Modal transparent visible={modalMode !== null} animationType="fade" onRequestClose={() => setModalMode(null)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modal}>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.modalFields}>
              <Text style={styles.modalTitle}>{modalMode === 'create' ? 'Tạo Loại công việc' : 'Sửa Loại công việc'}</Text>
              {modalMode === 'create' ? (
                <Field
                  label="Mã"
                  required
                  value={formValues.code}
                  onChangeText={(code) => setFormValues((values) => ({ ...values, code }))}
                  placeholder="Nhập mã Loại công việc"
                  maxLength={20}
                  autoCapitalize="characters"
                />
              ) : null}
              <Field
                label="Tên"
                required
                value={formValues.name}
                onChangeText={(name) => setFormValues((values) => ({ ...values, name }))}
                placeholder="Nhập tên Loại công việc"
                maxLength={200}
              />
              <SelectField
                label="Nghề phù hợp"
                value={formValues.tradeId}
                options={[{ value: '', label: 'Không chọn' }, ...trades.map((trade) => ({ value: String(trade.id), label: trade.name }))]}
                onChange={(tradeId) => setFormValues((values) => ({ ...values, tradeId }))}
              />
              <Field
                label="Mô tả"
                value={formValues.description}
                onChangeText={(description) => setFormValues((values) => ({ ...values, description }))}
                placeholder="Nhập mô tả (nếu có)"
                maxLength={4000}
                multiline
                numberOfLines={4}
                textAlignVertical="top"
                style={styles.descriptionField}
              />
              {formError ? <Text accessibilityRole="alert" style={styles.error}>{formError}</Text> : null}
            </ScrollView>
            <View style={styles.modalActions}>
              <Button kind="secondary" label="Quay lại" onPress={() => setModalMode(null)} />
              <Button
                label="Lưu"
                disabled={createWorkType.isPending || updateWorkType.isPending}
                onPress={() => void saveWorkType()}
              />
            </View>
          </View>
        </View>
      </Modal>

      <Modal transparent visible={showCopy} animationType="fade" onRequestClose={() => setShowCopy(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modal}>
            <Text style={styles.modalTitle}>Sao chép từ dự án khác</Text>
            <Text style={styles.modalDescription}>Chọn Loại công việc có danh mục đang Hiệu lực. Mã được giữ nguyên; bản sao tạo một phiên bản Nháp.</Text>
            {sourcesQuery.isLoading ? <Text style={styles.muted}>Đang tải danh sách nguồn…</Text> : null}
            {sourcesQuery.error ? <Text accessibilityRole="alert" style={styles.error}>{sourcesQuery.error instanceof Error ? sourcesQuery.error.message : 'Không tải được danh sách nguồn.'}</Text> : null}
            {sourcesQuery.data !== undefined && !parsedSources.success ? <Text accessibilityRole="alert" style={styles.error}>Dữ liệu danh sách nguồn không hợp lệ.</Text> : null}
            {!sourcesQuery.isLoading && !sourcesQuery.error && sourcesQuery.data !== undefined && parsedSources.success && sourceOptions.length === 0 ? (
              <Text style={styles.muted}>Chưa có Loại công việc nào ở dự án khác có danh mục Hiệu lực.</Text>
            ) : null}
            {sourceOptions.length > 0 ? (
              <SelectField label="Loại công việc nguồn" required value={selectedSourceId} options={sourceOptions} onChange={setSelectedSourceId} placeholder="Chọn Loại công việc" />
            ) : null}
            <View style={styles.modalActions}>
              <Button kind="secondary" label="Quay lại" onPress={() => setShowCopy(false)} />
              <Button
                label="Sao chép"
                disabled={!selectedSourceId || copyWorkType.isPending || sourcesQuery.isLoading || !parsedSources.success}
                onPress={() => void submitCopy()}
              />
            </View>
          </View>
        </View>
      </Modal>

      <ConfirmDialog
        visible={confirmation !== null}
        title={confirmation?.title ?? ''}
        message={confirmation?.message ?? ''}
        onCancel={() => setConfirmState(null)}
        onConfirm={() => void confirmAction()}
      />
      <RefusalDialog
        visible={refusalMessage !== null}
        title="Không thể xóa Loại công việc"
        message={refusalMessage ?? ''}
        onClose={() => setRefusalMessage(null)}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: 0, gap: 16, backgroundColor: color.bg, flexGrow: 1 },
  heading: { minHeight: 36, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16 },
  headingNarrow: { alignItems: 'flex-start', flexDirection: 'column' },
  headingActions: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', flexWrap: 'wrap', gap: 12 },
  headingActionsNarrow: { justifyContent: 'flex-start' },
  title: { color: color.text, fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '600' },
  filters: { flexDirection: 'row', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 },
  filtersNarrow: { alignItems: 'stretch' },
  filterInput: { width: 200 },
  success: { color: '#166534', fontSize: 14, lineHeight: 20 },
  notice: { padding: 12, color: '#92400E', backgroundColor: '#FEF3C7', borderRadius: 8, fontSize: 14 },
  cellText: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  muted: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  catalogCell: { alignItems: 'flex-start', gap: 2 },
  catalogChipText: { fontFamily: font.family },
  actionsCell: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 16, rowGap: 2 },
  actionText: { color: color.primary, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  tableSection: { alignItems: 'flex-start' },
  pagination: { minHeight: 36, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', flexWrap: 'wrap', gap: 16, paddingVertical: 8 },
  paginationNarrow: { alignItems: 'flex-start' },
  paginationText: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  paginationActions: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  pageButtonText: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  pageButtonDisabled: { color: '#9CA3AF' },
    helperText: { maxWidth: 1152, color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  error: { color: '#991B1B', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  modalOverlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: color.overlay },
  modal: { width: '100%', maxWidth: 560, maxHeight: '88%', gap: 18, padding: 24, borderRadius: 12, backgroundColor: color.bg },
  modalFields: { gap: 16 },
  modalTitle: { color: color.text, fontFamily: font.family, fontSize: 18, lineHeight: 26, fontWeight: '700' },
  modalDescription: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  descriptionField: { minHeight: 112, paddingTop: 12 },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8 },
});
