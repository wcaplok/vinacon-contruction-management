// MH-W02 Tổ
import { useMemo, useState } from 'react';
import { router } from 'expo-router';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { CREW_STATUS_LABEL, COMMANDS, SCREENS, type Blocker } from '@vinacon/shared';
import { z } from 'zod';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { ApiClientError } from '../../../src/api/client';
import { useCmd, useQ } from '../../../src/api/hooks';
import { useSession } from '../../../src/session';
import { ConfirmDialog } from '../../../src/ui/ConfirmDialog';
import { DataTable, type DataColumn } from '../../../src/ui/DataTable';
import type { TableSort } from '../../../src/ui/table-sort';
import { Field } from '../../../src/ui/Field';
import { RefusalDialog } from '../../../src/ui/RefusalDialog';
import { SelectField } from '../../../src/ui/SelectField';
import { StatusChip } from '../../../src/ui/StatusChip';

const SCREEN = SCREENS.find((screen) => screen.code === 'MH-W02');
const crewActionLabel = {
  update: COMMANDS.CREW_UPDATE.title.replace(/ Tổ$/, ''),
  deactivate: COMMANDS.CREW_DEACTIVATE.title.replace(/ Tổ$/, ''),
  reactivate: COMMANDS.CREW_REACTIVATE.title.replace(/ Tổ$/, ''),
};
const crewCreateSchema = COMMANDS.CREW_CREATE.input;
const crewCreateFormSchema = crewCreateSchema.extend({
  tradeId: z.number({ invalid_type_error: 'Chọn nghề.' }).int('Chọn nghề.').positive('Chọn nghề.'),
  leaderAccountId: z.number({ invalid_type_error: 'Chọn Tổ trưởng.' }).int('Chọn Tổ trưởng.').positive('Chọn Tổ trưởng.'),
});
const crewUpdateSchema = z.object({
  name: crewCreateSchema.shape.name,
  tradeId: crewCreateSchema.shape.tradeId,
  note: crewCreateSchema.shape.note,
});
const crewListSchema = z.object({
  items: z.array(z.object({
    id: z.number(),
    code: z.string(),
    name: z.string(),
    tradeId: z.number(),
    tradeName: z.string(),
    status: z.enum(['ACTIVE', 'INACTIVE']),
    note: z.string().nullable(),
    leaderAccountId: z.number().nullable(),
    leaderName: z.string().nullable(),
    memberCount: z.number(),
    projectCodes: z.array(z.string()),
  })),
  total: z.number(),
});
const tradesSchema = z.array(z.object({ id: z.number(), name: z.string() }));
const projectsSchema = z.array(z.object({ id: z.number(), code: z.string(), name: z.string() }));
const accountOptionsSchema = z.array(z.object({ id: z.number(), fullName: z.string(), jobTitle: z.string().nullable() }));
type CrewRow = z.infer<typeof crewListSchema>['items'][number];
type CreateValues = z.input<typeof crewCreateFormSchema>;
type UpdateValues = z.input<typeof crewUpdateSchema>;

export default function CrewsScreen() {
  const { width } = useWindowDimensions();
  const { me } = useSession();
  const isAdmin = Boolean(me?.isAdmin);
  const [search, setSearch] = useState('');
  const [tradeFilter, setTradeFilter] = useState('ALL');
  const [projectFilter, setProjectFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<TableSort | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [selectedCrew, setSelectedCrew] = useState<CrewRow | null>(null);
  const [showEdit, setShowEdit] = useState(false);
  const [confirmAction, setConfirmAction] = useState<'deactivate' | 'reactivate' | null>(null);
  const [refusal, setRefusal] = useState<{ message: string; blockers: Blocker[]; crewName: string } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const isPhone = width < 640;
  const tableWidth = Math.max(1140, width - 288);
  const scaleColumnWidth = (baseWidth: number) => baseWidth * (tableWidth / 1140);

  const createForm = useForm<CreateValues>({
    resolver: zodResolver(crewCreateFormSchema),
    defaultValues: { code: '', name: '', tradeId: 0, leaderAccountId: 0, note: '' },
  });
  const updateForm = useForm<UpdateValues>({
    resolver: zodResolver(crewUpdateSchema),
    defaultValues: { name: '', tradeId: 0, note: '' },
  });

  const crewParams = useMemo(() => ({
    page,
    pageSize: 10,
    q: search.trim() || undefined,
    tradeId: tradeFilter === 'ALL' ? undefined : Number(tradeFilter),
    projectId: projectFilter === 'ALL' ? undefined : Number(projectFilter),
    status: statusFilter === 'ALL' ? undefined : statusFilter as 'ACTIVE' | 'INACTIVE',
  }), [page, projectFilter, search, statusFilter, tradeFilter]);
  const crewsQuery = useQ('CREWS', crewParams, { allPages: sort !== null });
  const tradesQuery = useQ('TRADES', {});
  const projectsQuery = useQ('PROJECTS', {});
  const accountOptionsQuery = useQ('ACCOUNT_OPTIONS', {}, { enabled: isAdmin && showCreate });
  const crews = crewsQuery.data ? crewListSchema.parse(crewsQuery.data) : { items: [], total: 0 };
  const trades = tradesQuery.data ? tradesSchema.parse(tradesQuery.data) : [];
  const projects = projectsQuery.data ? projectsSchema.parse(projectsQuery.data) : [];
  const accountOptions = accountOptionsQuery.data ? accountOptionsSchema.parse(accountOptionsQuery.data) : [];
  const pageCount = Math.max(1, Math.ceil(crews.total / crewParams.pageSize));
  const firstCrew = crews.total ? (page - 1) * crewParams.pageSize + 1 : 0;
  const lastCrew = Math.min(page * crewParams.pageSize, crews.total);

  const createCrew = useCmd('CREW_CREATE', { invalidate: ['CREWS'] });
  const updateCrew = useCmd('CREW_UPDATE', { invalidate: ['CREWS'] });
  const deactivateCrew = useCmd('CREW_DEACTIVATE', { invalidate: ['CREWS'] });
  const reactivateCrew = useCmd('CREW_REACTIVATE', { invalidate: ['CREWS'] });

  const tradeFilterOptions = useMemo(() => [
    { value: 'ALL', label: 'Tất cả' },
    ...trades.map((trade) => ({ value: String(trade.id), label: trade.name })),
  ], [trades]);
  const projectFilterOptions = useMemo(() => [
    { value: 'ALL', label: 'Tất cả' },
    ...projects.map((project) => ({ value: String(project.id), label: `${project.code} · ${project.name}` })),
  ], [projects]);
  const tradeOptions = useMemo(() => trades.map((trade) => ({ value: String(trade.id), label: trade.name })), [trades]);
  const leaderOptions = useMemo(() => accountOptions.map((account) => ({
    value: String(account.id),
    label: account.jobTitle ? `${account.fullName} · ${account.jobTitle}` : account.fullName,
  })), [accountOptions]);

  function startCreate() {
    setMessage(null);
    setShowCreate(true);
    setShowEdit(false);
    setSelectedCrew(null);
    createForm.reset({ code: '', name: '', tradeId: 0, leaderAccountId: 0, note: '' });
  }

  function startEdit(crew: CrewRow) {
    setMessage(null);
    setSelectedCrew(crew);
    setShowEdit(true);
    setShowCreate(false);
    updateForm.reset({ name: crew.name, tradeId: crew.tradeId, note: crew.note ?? '' });
  }

  function closeForm() {
    setShowCreate(false);
    setShowEdit(false);
    setSelectedCrew(null);
    setMessage(null);
  }

  function openStatusConfirmation(crew: CrewRow, action: 'deactivate' | 'reactivate') {
    setMessage(null);
    setRefusal(null);
    setSelectedCrew(crew);
    setConfirmAction(action);
  }

  async function saveCreate(values: CreateValues) {
    setMessage(null);
    try {
      await createCrew.mutateAsync({
        ...values,
        code: values.code.trim(),
        name: values.name.trim(),
        note: values.note?.trim() || undefined,
      });
      setShowCreate(false);
      createForm.reset({ code: '', name: '', tradeId: 0, leaderAccountId: 0, note: '' });
      setPage(1);
      setMessage('Đã tạo Tổ.');
    } catch (error) {
      if (error instanceof ApiClientError && error.body.error.rule === 'uq_crew_code') {
        createForm.setError('code', { message: error.message });
      } else {
        setMessage(error instanceof Error ? error.message : 'Không thể tạo Tổ.');
      }
    }
  }

  async function saveUpdate(values: UpdateValues) {
    if (!selectedCrew) return;
    setMessage(null);
    try {
      await updateCrew.mutateAsync({
        crewId: selectedCrew.id,
        name: values.name.trim(),
        tradeId: values.tradeId,
        note: values.note?.trim() || undefined,
      });
      setShowEdit(false);
      setSelectedCrew(null);
      setMessage('Đã cập nhật Tổ.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Không thể cập nhật Tổ.');
    }
  }

  async function confirmStatusChange() {
    if (!selectedCrew || !confirmAction) return;
    const action = confirmAction;
    setMessage(null);
    try {
      if (action === 'deactivate') await deactivateCrew.mutateAsync({ crewId: selectedCrew.id });
      else await reactivateCrew.mutateAsync({ crewId: selectedCrew.id });
      setConfirmAction(null);
      setMessage(action === 'deactivate' ? 'Đã ngừng hoạt động Tổ.' : 'Đã kích hoạt lại Tổ.');
      setSelectedCrew(null);
    } catch (error) {
      setConfirmAction(null);
      if (action === 'deactivate' && error instanceof ApiClientError && error.body.error.code === 'BLOCKED') {
        setRefusal({
          message: 'Tổ còn Công việc chưa Hoàn tất hoặc Đã hủy:',
          blockers: (error.body.error.blockers ?? []).map((blocker) => ({
            ...blocker,
            todo: 'Việc cần làm: Điều phối viên thu hồi hoặc Quản lý dự án hủy Công việc còn mở, rồi ngừng hoạt động.',
          })),
          crewName: selectedCrew.name,
        });
      } else {
        setMessage(error instanceof Error ? error.message : 'Không thể cập nhật trạng thái Tổ.');
      }
      setSelectedCrew(null);
    }
  }

  const columns: DataColumn<CrewRow>[] = [
    { key: 'code', label: 'Mã', width: scaleColumnWidth(110), sortValue: (row) => row.code, render: (crew) => <Text numberOfLines={1} style={styles.cellText}>{crew.code}</Text> },
    { key: 'name', label: 'Tên Tổ', width: scaleColumnWidth(200), sortValue: (row) => row.name, render: (crew) => <Text numberOfLines={1} style={styles.cellText}>{crew.name}</Text> },
    { key: 'trade', label: 'Nghề', width: scaleColumnWidth(140), sortValue: (row) => row.tradeName, render: (crew) => <Text numberOfLines={1} style={styles.cellText}>{crew.tradeName}</Text> },
    { key: 'leader', label: 'Tổ trưởng', width: scaleColumnWidth(180), sortValue: (row) => row.leaderName, render: (crew) => <Text numberOfLines={1} style={styles.cellText}>{crew.leaderName || '—'}</Text> },
    { key: 'memberCount', label: 'Số thành viên', width: scaleColumnWidth(130), sortValue: (row) => row.memberCount, render: (crew) => <Text style={styles.cellText}>{crew.memberCount}</Text> },
    {
      key: 'status', label: 'Trạng thái', width: scaleColumnWidth(150),
      sortValue: (row) => CREW_STATUS_LABEL[row.status],
      render: (crew) => <StatusChip
        label={CREW_STATUS_LABEL[crew.status]}
        colorName={crew.status === 'ACTIVE' ? 'green' : 'gray'}
        style={{ backgroundColor: crew.status === 'ACTIVE' ? '#DCFCE7' : '#E5E7EB' }}
        textStyle={{ color: crew.status === 'ACTIVE' ? '#166534' : '#8A8A8A' }}
      />,
    },
    {
      key: 'actions', label: 'Thao tác', width: scaleColumnWidth(230),
      render: (crew) => <View style={styles.actionsCell}>
        <Pressable accessibilityRole="link" onPress={() => router.push(`/web/crews/${crew.id}` as never)}><Text style={styles.rowAction}>Xem hồ sơ</Text></Pressable>
        {isAdmin && crew.status === 'ACTIVE' ? <>
          <Pressable accessibilityRole="button" onPress={() => startEdit(crew)}><Text style={styles.rowAction}>{crewActionLabel.update}</Text></Pressable>
          <Pressable accessibilityRole="button" onPress={() => openStatusConfirmation(crew, 'deactivate')}><Text style={styles.rowAction}>{crewActionLabel.deactivate}</Text></Pressable>
        </> : null}
        {isAdmin && crew.status === 'INACTIVE' ? <Pressable accessibilityRole="button" onPress={() => openStatusConfirmation(crew, 'reactivate')}><Text style={styles.rowAction}>{crewActionLabel.reactivate}</Text></Pressable> : null}
      </View>,
    },
  ];

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={[styles.heading, isPhone && styles.headingPhone]}>
        <Text style={styles.title}>{SCREEN?.name ?? 'Tổ'}</Text>
        {isAdmin ? <Pressable accessibilityRole="button" onPress={startCreate} style={[styles.createButton, isPhone && styles.createButtonPhone]}><Text style={styles.createButtonText}>{COMMANDS.CREW_CREATE.title}</Text></Pressable> : null}
      </View>

      <View style={styles.filters}>
        <View style={[styles.filterGroup, isPhone && styles.filterGroupFull]}>
          <SelectField label="Nghề" value={tradeFilter} options={tradeFilterOptions} allOptionValue="ALL" onChange={(value) => { setTradeFilter(value); setPage(1); }} />
        </View>
          <View style={[styles.filterGroup, isPhone && styles.filterGroupFull]}>
            <SelectField label="Dự án" value={projectFilter} options={projectFilterOptions} allOptionValue="ALL" onChange={(value) => { setProjectFilter(value); setPage(1); }} />
          </View>
        <View style={[styles.filterGroup, isPhone && styles.filterGroupFull]}>
          <SelectField label="Trạng thái" value={statusFilter} allOptionValue="ALL" options={[
            { value: 'ALL', label: 'Tất cả' },
            { value: 'ACTIVE', label: CREW_STATUS_LABEL.ACTIVE },
            { value: 'INACTIVE', label: CREW_STATUS_LABEL.INACTIVE },
          ]} onChange={(value) => { setStatusFilter(value); setPage(1); }} />
        </View>
        <View style={[styles.filterGroup, styles.searchGroup, isPhone && styles.filterGroupFull]}>
          <Text style={styles.filterLabel}>Tìm</Text>
          <TextInput
            accessibilityLabel="Mã, tên Tổ hoặc Tổ trưởng"
            value={search}
            onChangeText={(value) => { setSearch(value); setPage(1); }}
            placeholder="Mã, tên Tổ hoặc Tổ trưởng"
            autoComplete="off"
            autoCorrect={false}
            style={styles.search}
          />
        </View>
      </View>

      {crewsQuery.error ? <Text accessibilityRole="alert" style={styles.error}>{crewsQuery.error instanceof Error ? crewsQuery.error.message : 'Không tải được danh sách Tổ.'}</Text> : null}
      {tradesQuery.error ? <Text accessibilityRole="alert" style={styles.error}>{tradesQuery.error instanceof Error ? tradesQuery.error.message : 'Không tải được danh sách nghề.'}</Text> : null}
        {projectsQuery.error ? <Text accessibilityRole="alert" style={styles.error}>{projectsQuery.error instanceof Error ? projectsQuery.error.message : 'Không tải được danh sách Dự án.'}</Text> : null}
      {message ? <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text> : null}

      <View style={styles.tableFrame}>
        <DataTable
          columns={columns}
          rows={crews.items}
          sorting={{ value: sort, onChange: (next) => { setSort(next); setPage(1); } }}
          pagination={sort ? { page, pageSize: crewParams.pageSize } : undefined}
          tableWidth={tableWidth}
          getRowKey={(crew) => crew.id}
          emptyLabel={crewsQuery.isLoading ? 'Đang tải danh sách Tổ…' : 'Không có Tổ phù hợp.'}
        />
      </View>
      <View style={[styles.pagination, isPhone && styles.paginationPhone]}>
        <Text style={styles.paginationText}>{firstCrew}–{lastCrew} trên {crews.total}</Text>
        <Pressable accessibilityRole="button" disabled={page <= 1} onPress={() => setPage((current) => Math.max(1, current - 1))}><Text style={[styles.paginationText, page <= 1 && styles.disabledText]}>‹ Trước</Text></Pressable>
        <Text style={styles.paginationText}>Trang {page}</Text>
        <Pressable accessibilityRole="button" disabled={page >= pageCount} onPress={() => setPage((current) => Math.min(pageCount, current + 1))}><Text style={[styles.paginationText, page >= pageCount && styles.disabledText]}>Sau ›</Text></Pressable>
      </View>

      <ConfirmDialog
        visible={Boolean(confirmAction && selectedCrew)}
        title={confirmAction === 'deactivate'
          ? `Ngừng hoạt động ${selectedCrew?.code ?? ''} ${selectedCrew?.name ?? ''}?`
          : `Kích hoạt lại ${selectedCrew?.code ?? ''} ${selectedCrew?.name ?? ''}?`}
        message={confirmAction === 'deactivate'
          ? 'Tổ sẽ không thể được chọn vào dự án mới.'
          : `Tổ sẽ hoạt động và có thể được chọn vào dự án. Tổ trưởng ${selectedCrew?.leaderName ?? ''} đang Hoạt động.`}
        onCancel={() => { setConfirmAction(null); setSelectedCrew(null); }}
        onConfirm={() => void confirmStatusChange()}
      />

      <RefusalDialog
        visible={Boolean(refusal)}
        title={refusal ? `Chưa ngừng hoạt động được ${refusal.crewName}` : undefined}
        closeLabel="Quay lại"
        message={refusal?.message ?? ''}
        blockers={refusal?.blockers ?? []}
        onClose={() => setRefusal(null)}
      />

      <Modal transparent visible={showCreate || showEdit} animationType="fade" onRequestClose={closeForm}>
        <View style={[styles.overlay, isPhone && styles.overlayPhone]}>
          <View style={[styles.dialog, isPhone && styles.dialogPhone]}>
            <Text style={styles.dialogTitle}>{showCreate ? COMMANDS.CREW_CREATE.title : `${COMMANDS.CREW_UPDATE.title} ${selectedCrew?.code ?? ''}`}</Text>
            <ScrollView style={styles.formFields} contentContainerStyle={styles.formFieldsContent} keyboardShouldPersistTaps="handled">
              {showCreate ? <Controller control={createForm.control} name="code" render={({ field, fieldState }) => <Field label="Mã Tổ" required placeholder="Nhập mã" value={field.value} onChangeText={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} />} /> : (
                <View style={styles.formField}><Text style={styles.formLabel}>Mã Tổ</Text><TextInput editable={false} value={selectedCrew?.code ?? ''} style={[styles.modalInput, styles.disabledInput]} /></View>
              )}
              {showCreate ? <Controller control={createForm.control} name="name" render={({ field, fieldState }) => <Field label="Tên Tổ" required placeholder="Nhập tên" value={field.value} onChangeText={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} />} /> : null}
              {showEdit ? <Controller control={updateForm.control} name="name" render={({ field, fieldState }) => <Field label="Tên Tổ" required placeholder="Nhập tên" value={field.value} onChangeText={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} />} /> : null}
              {showCreate ? <Controller control={createForm.control} name="tradeId" render={({ field, fieldState }) => <SelectField label="Nghề" required value={field.value ? String(field.value) : ''} options={tradeOptions} placeholder="Chọn nghề" onChange={(value) => field.onChange(Number(value))} error={fieldState.error?.message} />} /> : null}
              {showEdit ? <Controller control={updateForm.control} name="tradeId" render={({ field, fieldState }) => <SelectField label="Nghề" required value={field.value ? String(field.value) : ''} options={tradeOptions} placeholder="Chọn nghề" onChange={(value) => field.onChange(Number(value))} error={fieldState.error?.message} />} /> : null}
              {showCreate ? <Controller control={createForm.control} name="note" render={({ field, fieldState }) => <Field label="Ghi chú" placeholder="Nhập ghi chú" value={field.value ?? ''} onChangeText={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} multiline />} /> : null}
              {showEdit ? <Controller control={updateForm.control} name="note" render={({ field, fieldState }) => <Field label="Ghi chú" placeholder="Nhập ghi chú" value={field.value ?? ''} onChangeText={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} multiline />} /> : null}
              {showCreate ? <>
                <Controller control={createForm.control} name="leaderAccountId" render={({ field, fieldState }) => <SelectField label="Tổ trưởng" required value={field.value ? String(field.value) : ''} options={leaderOptions} placeholder="Chọn tài khoản đang Hoạt động" onChange={(value) => field.onChange(Number(value))} error={fieldState.error?.message} />} />
                {accountOptionsQuery.error ? <Text accessibilityRole="alert" style={styles.error}>{accountOptionsQuery.error instanceof Error ? accountOptionsQuery.error.message : 'Không tải được tài khoản.'}</Text> : null}
                <Pressable accessibilityRole="link" onPress={() => { closeForm(); router.push('/web/accounts' as never); }}><Text style={styles.accountLink}>Chưa có tài khoản cho Tổ trưởng? Tạo tài khoản ›</Text></Pressable>
              </> : null}
              {message ? <Text accessibilityRole="alert" style={styles.error}>{message}</Text> : null}
            </ScrollView>
            <Text style={styles.formNote}>{showCreate
              ? 'Tổ lập ở cấp công ty, không gắn dự án; chọn Tổ vào dự án ở màn hình Tổ tham gia.'
              : 'Mã Tổ không sửa được. Đổi Tổ trưởng làm ở hồ sơ Tổ. Mỗi lần sửa được ghi vào lịch sử thay đổi.'}</Text>
            <View style={styles.dialogActions}>
              <Pressable accessibilityRole="button" onPress={closeForm} style={styles.secondaryButton}><Text style={styles.secondaryButtonText}>Quay lại</Text></Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={createCrew.isPending || updateCrew.isPending || trades.length === 0 || (showCreate && accountOptionsQuery.isLoading)}
                onPress={showCreate ? createForm.handleSubmit(saveCreate) : updateForm.handleSubmit(saveUpdate)}
                style={[styles.primaryButton, (createCrew.isPending || updateCrew.isPending) && styles.disabled]}
              ><Text style={styles.primaryButtonText}>{createCrew.isPending || updateCrew.isPending ? 'Đang lưu…' : 'Lưu'}</Text></Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, width: '100%', gap: 16, paddingBottom: 48, backgroundColor: '#FFFFFF' },
  heading: { width: '100%', minHeight: 36, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  headingPhone: { alignItems: 'stretch', flexDirection: 'column' },
  title: { color: '#1A1A1A', fontFamily: 'Arial', fontSize: 20, lineHeight: 28, fontWeight: '600' },
  createButton: { minHeight: 36, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, borderRadius: 8, backgroundColor: '#1D4ED8' },
  createButtonPhone: { width: '100%' },
  createButtonText: { color: '#FFFFFF', fontFamily: 'Arial', fontSize: 14, lineHeight: 20, fontWeight: '600' },
  filters: { width: '100%', flexDirection: 'row', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 },
  filterGroup: { width: 200, gap: 6 },
  filterGroupFull: { width: '100%' },
  searchGroup: { flexGrow: 1, minWidth: 200 },
  filterLabel: { color: '#1A1A1A', fontFamily: 'Arial', fontSize: 14, lineHeight: 20, fontWeight: '600' },
  search: { width: '100%', minHeight: 48, paddingVertical: 8, paddingHorizontal: 12, borderWidth: 1, borderColor: '#D4D4D4', borderRadius: 8, backgroundColor: '#FFFFFF', color: '#1A1A1A', fontFamily: 'Arial', fontSize: 14, lineHeight: 20, outlineWidth: 0 },
  error: { color: '#991B1B', fontFamily: 'Arial', fontSize: 14, lineHeight: 20 },
  message: { color: '#166534', fontFamily: 'Arial', fontSize: 14, lineHeight: 20 },
  cellText: { color: '#1A1A1A', fontFamily: 'Arial', fontSize: 14, lineHeight: 20 },
  actionsCell: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  tableFrame: { width: '100%', borderWidth: 1, borderColor: '#D4D4D4', borderRadius: 8, overflow: 'hidden', backgroundColor: '#FFFFFF' },
  rowAction: { color: '#1D4ED8', fontFamily: 'Arial', fontSize: 13, lineHeight: 18 },
  pagination: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 16 },
  paginationPhone: { width: '100%', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10, columnGap: 8 },
  paginationText: { color: '#5C5C5C', fontFamily: 'Arial', fontSize: 14, lineHeight: 20 },
  disabledText: { color: '#8A8A8A' },
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0,0,0,0.45)' },
  overlayPhone: { padding: 12 },
  dialog: { width: '100%', maxWidth: 560, maxHeight: '90%', gap: 16, padding: 24, borderRadius: 12, backgroundColor: '#FFFFFF', shadowColor: '#000000', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.18, shadowRadius: 24, elevation: 8 },
  dialogPhone: { padding: 16 },
  dialogTitle: { color: '#1A1A1A', fontFamily: 'Arial', fontSize: 16, lineHeight: 24, fontWeight: '600' },
  formFields: { flexShrink: 1 },
  formFieldsContent: { gap: 16, paddingBottom: 4, paddingHorizontal: 2 },
  formField: { gap: 6 },
  formLabel: { color: '#1A1A1A', fontFamily: 'Arial', fontSize: 14, lineHeight: 20, fontWeight: '600' },
  modalInput: { minHeight: 48, paddingVertical: 8, paddingHorizontal: 12, borderWidth: 1, borderColor: '#D4D4D4', borderRadius: 8, color: '#1A1A1A', fontFamily: 'Arial', fontSize: 14, lineHeight: 20, outlineWidth: 0 },
  disabledInput: { backgroundColor: '#F3F4F6', color: '#5C5C5C' },
  accountLink: { color: '#1D4ED8', fontFamily: 'Arial', fontSize: 14, lineHeight: 20 },
  formNote: { color: '#5C5C5C', fontFamily: 'Arial', fontSize: 14, lineHeight: 20 },
  dialogActions: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 8 },
  primaryButton: { minHeight: 36, minWidth: 56, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, borderWidth: 1, borderColor: '#1D4ED8', borderRadius: 8, backgroundColor: '#1D4ED8' },
  primaryButtonText: { color: '#FFFFFF', fontFamily: 'Arial', fontSize: 14, lineHeight: 20, fontWeight: '600' },
  secondaryButton: { minHeight: 36, minWidth: 56, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, borderWidth: 1, borderColor: '#D4D4D4', borderRadius: 8, backgroundColor: '#FFFFFF' },
  secondaryButtonText: { color: '#1A1A1A', fontFamily: 'Arial', fontSize: 14, lineHeight: 20, fontWeight: '600' },
  disabled: { opacity: 0.55 },
});
