// MH-W01 Tài khoản
import { useMemo, useRef, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { z } from 'zod';
import { ACCOUNT_STATUSES, ACCOUNT_STATUS_LABEL, COMMANDS, ROLE_LABEL, SCREENS, type ListView } from '@vinacon/shared';
import { ApiClientError } from '../../src/api/client';
import { useCmd, useQ } from '../../src/api/hooks';
import { fmtDate } from '../../src/format';
import { useRetainedListView } from '../../src/api/use-retained-list-view';
import { useSession } from '../../src/session';
import { ConfirmDialog } from '../../src/ui/ConfirmDialog';
import { DataTable, type DataColumn } from '../../src/ui/DataTable';
import { Field } from '../../src/ui/Field';
import { StatusChip } from '../../src/ui/StatusChip';
import { ProcessedListSearchHint, RetainedListTabs } from '../../src/ui/RetainedListTabs';

const SCREEN = SCREENS.find((screen) => screen.code === 'MH-W01');
const accountCreateSchema = COMMANDS.ACCOUNT_CREATE.input;
const accountFormSchema = accountCreateSchema.extend({ email: z.string().email().max(255).or(z.literal('')).optional() });
type AccountForm = z.input<typeof accountFormSchema>;
const accountListSchema = z.object({
  items: z.array(z.object({
    id: z.number(),
    fullName: z.string(),
    phone: z.string(),
    email: z.string().nullable(),
    jobTitle: z.string().nullable(),
    isAdmin: z.boolean(),
    status: z.enum(['ACTIVE', 'LOCKED']),
    lockReason: z.string().nullable(),
  })),
  total: z.number(),
  viewCounts: z.object({ open: z.number(), processed: z.number(), total: z.number() }),
});
const projectListSchema = z.array(z.object({ id: z.number(), code: z.string(), name: z.string() }));
const holdingsSchema = z.object({
  leaderOf: z.array(z.object({ crewId: z.number(), code: z.string(), name: z.string() })),
  memberships: z.array(z.object({ projectId: z.number(), projectCode: z.string(), projectName: z.string(), role: z.string() })),
  projectHistory: z.array(z.object({
    memberId: z.number(), projectId: z.number(), projectCode: z.string(), projectName: z.string(), role: z.string(),
    validFrom: z.string(), validTo: z.string().nullable(),
  })),
  openIssues: z.array(z.object({ projectId: z.number(), projectCode: z.string(), projectName: z.string(), count: z.number() })),
});
const passwordResultSchema = z.object({ data: z.object({ tempPassword: z.string() }) });
const accountViewLabels: Record<ListView, string> = { OPEN: ACCOUNT_STATUS_LABEL.ACTIVE, PROCESSED: ACCOUNT_STATUS_LABEL.LOCKED, ALL: 'Tất cả' };
type AccountRow = z.infer<typeof accountListSchema>['items'][number];
type TemporaryAccount = { fullName: string; phone: string; password: string; heading: string };
type AccountFilterOption = { value: string; label: string };

function AccountFilter({ label, value, options, onChange, fullWidth = false }: { label: string; value: string; options: AccountFilterOption[]; onChange(value: string): void; fullWidth?: boolean }) {
  const [visible, setVisible] = useState(false);
  const [popup, setPopup] = useState({ left: 12, top: 12, width: 200, height: 128 });
  const anchorRef = useRef<View>(null);
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const selected = options.find((option) => option.value === value)?.label ?? 'Tất cả';

  function openOptions() {
    anchorRef.current?.measureInWindow((x, y, anchorWidth, anchorHeight) => {
      const popupWidth = Math.min(Math.max(anchorWidth, 200), screenWidth - 24);
      const popupHeight = Math.min(options.length * 40 + 16, 280, screenHeight * 0.7);
      const left = Math.max(12, Math.min(x, screenWidth - popupWidth - 12));
      const below = y + anchorHeight + 4;
      const top = below + popupHeight <= screenHeight - 12 ? below : Math.max(12, y - popupHeight - 4);
      setPopup({ left, top, width: popupWidth, height: popupHeight });
      setVisible(true);
    });
  }

  return (
    <View style={[styles.filterGroup, fullWidth && styles.filterGroupFull]}>
      <Text style={styles.filterLabel}>{label}</Text>
      <Pressable
        ref={anchorRef}
        accessibilityRole="combobox"
        accessibilityLabel={label}
        accessibilityState={{ expanded: visible }}
        onPress={openOptions}
        style={[styles.filterInput, fullWidth && styles.filterInputFull, visible && styles.filterInputFocused]}
      >
        <Text style={styles.filterValue}>{selected}</Text>
        <Text style={[styles.filterArrow, visible && styles.filterArrowFocused]}>▾</Text>
      </Pressable>
      <Modal transparent visible={visible} animationType="fade" onRequestClose={() => setVisible(false)}>
        <View style={styles.filterOverlay}>
          <Pressable accessibilityRole="button" accessibilityLabel="Đóng danh sách lựa chọn" onPress={() => setVisible(false)} style={styles.filterOverlayTap} />
          <ScrollView
            showsVerticalScrollIndicator={popup.height < options.length * 40 + 16}
            style={[styles.filterOptions, popup]}
            contentContainerStyle={styles.filterOptionsContent}
          >
            {options.map((option, idx) => {
              const isSelected = option.value === value;
              const isLast = idx === options.length - 1;
              return (
                <Pressable
                  key={option.value}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  onPress={() => { onChange(option.value); setVisible(false); }}
                  style={[styles.filterOption, isSelected && styles.filterOptionSelected, isLast && styles.filterOptionLast]}
                >
                  <Text style={[styles.filterValue, isSelected && styles.filterOptionTextSelected]}>{option.label}</Text>
                  {isSelected ? <Text style={styles.filterCheckmark}>✓</Text> : null}
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

export default function AccountsScreen() {
  const { width } = useWindowDimensions();
  const useAccountCards = width < 1428;
  const isPhone = width < 640;
  const tableWidth = Math.max(1140, width - 288);
  const tableContentWidth = tableWidth - 2;
  const scaleColumnWidth = (baseWidth: number) => baseWidth * (tableContentWidth / 1140);
  const { me } = useSession();
  const [search, setSearch] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [view, setView] = useRetainedListView(`vinacon:list-view:accounts:${me?.accountId ?? 0}`);
  const [adminFilter, setAdminFilter] = useState('ALL');
  const [projectFilter, setProjectFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<AccountRow | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [showEdit, setShowEdit] = useState(false);
  const [showLock, setShowLock] = useState(false);
  const [showProjectHistory, setShowProjectHistory] = useState(false);
  const [temporaryAccount, setTemporaryAccount] = useState<TemporaryAccount | null>(null);
  const [copiedPassword, setCopiedPassword] = useState(false);
  const [copyMessage, setCopyMessage] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const form = useForm<AccountForm>({
    resolver: zodResolver(accountFormSchema),
    defaultValues: { fullName: '', phone: '', email: '', jobTitle: '', isAdmin: false },
  });

  const projectsQuery = useQ('PROJECTS', {});
  const parsedProjects = useMemo(() => projectListSchema.safeParse(projectsQuery.data), [projectsQuery.data]);
  const projects = parsedProjects.success ? parsedProjects.data : [];
  const accountsQuery = useQ('ACCOUNTS', {
    page,
    pageSize: 8,
    q: search.trim() || undefined,
    isAdmin: adminFilter === 'ALL' ? undefined : adminFilter === 'ADMIN',
    projectId: projectFilter === 'ALL' ? undefined : Number(projectFilter),
    view,
  });
  const parsedAccounts = useMemo(() => accountListSchema.safeParse(accountsQuery.data), [accountsQuery.data]);
  const accountPage = parsedAccounts.success ? parsedAccounts.data : { items: [], total: 0, viewCounts: { open: 0, processed: 0, total: 0 } };
  const accounts = accountPage.items;
  const accountViewCounts = accountPage.viewCounts;
  const pageSize = 8;
  const pageCount = Math.max(1, Math.ceil(accountPage.total / pageSize));
  const visibleAccounts = accounts;
  const firstAccount = accountPage.total ? (page - 1) * pageSize + 1 : 0;
  const lastAccount = Math.min(page * pageSize, accountPage.total);
  const holdingsQuery = useQ('ACCOUNT_HOLDINGS', { accountId: selected?.id ?? 1 }, { enabled: (showLock || showProjectHistory) && Boolean(selected) });
  const holdings = holdingsQuery.data ? holdingsSchema.parse(holdingsQuery.data) : null;
  const createAccount = useCmd('ACCOUNT_CREATE', { invalidate: ['ACCOUNTS'] });
  const updateAccount = useCmd('ACCOUNT_UPDATE', { invalidate: ['ACCOUNTS'] });
  const lockAccount = useCmd('ACCOUNT_LOCK', { invalidate: ['ACCOUNTS', 'ACCOUNT_HOLDINGS'] });
  const resetPassword = useCmd('ACCOUNT_RESET_PASSWORD', { invalidate: ['ACCOUNTS'] });

  function editAccount(account: AccountRow) {
    setSelected(account);
    setShowEdit(true);
    setShowCreate(false);
    setShowLock(false);
    setMessage(null);
    form.reset({ fullName: account.fullName, phone: account.phone, email: account.email ?? '', jobTitle: account.jobTitle ?? '', isAdmin: account.isAdmin });
  }

  function startCreate() {
    setSelected(null);
    setShowEdit(false);
    setShowCreate(true);
    setMessage(null);
    form.reset({ fullName: '', phone: '', email: '', jobTitle: '', isAdmin: false });
  }

  function requestLock(account: AccountRow) {
    setSelected(account);
    setShowEdit(false);
    setShowLock(true);
    setMessage(null);
  }

  function viewProjectHistory(account: AccountRow) {
    setSelected(account);
    setShowEdit(false);
    setShowCreate(false);
    setShowLock(false);
    setShowProjectHistory(true);
  }

  async function save(values: AccountForm) {
    setMessage(null);
    try {
      const email = values.email?.trim() || undefined;
      const jobTitle = values.jobTitle?.trim() || undefined;
      if (showCreate) {
        const result = passwordResultSchema.parse(await createAccount.mutateAsync({ ...values, email, jobTitle }));
        setTemporaryAccount({ fullName: values.fullName, phone: values.phone, password: result.data.tempPassword, heading: `Đã tạo tài khoản ${values.fullName}` });
        setCopiedPassword(false);
        setCopyMessage(null);
        setShowCreate(false);
        form.reset({ fullName: '', phone: '', email: '', jobTitle: '', isAdmin: false });
        return;
      }
      if (!selected) return;
      await updateAccount.mutateAsync({ accountId: selected.id, ...values, email: email ?? null, jobTitle });
      setMessage('Đã cập nhật tài khoản.');
        setShowEdit(false);
        setSelected(null);
    } catch (error) {
      setMessage(error instanceof ApiClientError ? error.message : 'Không thể lưu tài khoản.');
    }
  }

  async function lock(reason: string) {
    if (!selected) return;
    try {
      await lockAccount.mutateAsync({ accountId: selected.id, reason });
      setShowLock(false);
      setSelected(null);
      setMessage('Đã khóa tài khoản.');
    } catch (error) {
      setMessage(error instanceof ApiClientError ? error.message : 'Không thể khóa tài khoản.');
    }
  }

  async function resetAccountPassword(account: AccountRow) {
    try {
      const result = passwordResultSchema.parse(await resetPassword.mutateAsync({ accountId: account.id }));
      setTemporaryAccount({ fullName: account.fullName, phone: account.phone, password: result.data.tempPassword, heading: `Đã đặt lại mật khẩu cho ${account.fullName}` });
      setCopiedPassword(false);
      setCopyMessage(null);
    } catch (error) {
      setMessage(error instanceof ApiClientError ? error.message : 'Không thể đặt lại mật khẩu.');
    }
  }

  async function copyTemporaryPassword() {
    if (!temporaryAccount) return;
    try {
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(temporaryAccount.password);
        setCopiedPassword(true);
        setCopyMessage(null);
        return;
      }
      setCopiedPassword(false);
      setCopyMessage('Hãy chọn mật khẩu để sao chép thủ công.');
    } catch {
      setCopiedPassword(false);
      setCopyMessage('Không thể sao chép tự động. Hãy chọn mật khẩu để sao chép thủ công.');
    }
  }

  const holdingLines = holdings ? [
    `Tổ trưởng: ${holdings.leaderOf.length ? holdings.leaderOf.map((item) => `${item.code} ${item.name}`).join(', ') : 'Không có'}`,
    `Vai trò dự án: ${holdings.memberships.length ? holdings.memberships.map((item) => `${item.projectCode} ${item.projectName} · ${ROLE_LABEL[item.role as keyof typeof ROLE_LABEL] ?? item.role}`).join('; ') : 'Không có'}`,
    `Vướng mắc đang giữ: ${holdings.openIssues.length ? holdings.openIssues.map((item) => `${item.projectCode} ${item.projectName} · ${item.count}`).join('; ') : 'Không có'}`,
  ].join('\n') : holdingsQuery.error ? 'Không tải được việc đang giữ. Thử lại trước khi xác nhận.' : holdingsQuery.isLoading ? 'Đang tải việc đang giữ…' : 'Không có việc đang giữ.';

  const columns: DataColumn<AccountRow>[] = [
    { key: 'phone', label: 'Tên đăng nhập', width: scaleColumnWidth(100), sortValue: (account) => account.phone, render: (account) => <Text numberOfLines={1} style={styles.cellText}>{account.phone}</Text> },
    { key: 'fullName', label: 'Họ tên', width: scaleColumnWidth(145), sortValue: (account) => account.fullName, render: (account) => <Text numberOfLines={1} style={styles.cellText}>{account.fullName}</Text> },
    { key: 'jobTitle', label: 'Chức danh', width: scaleColumnWidth(160), sortValue: (account) => account.jobTitle, render: (account) => <Text numberOfLines={1} style={styles.cellText}>{account.jobTitle || '—'}</Text> },
    { key: 'email', label: 'Email', width: scaleColumnWidth(170), sortValue: (account) => account.email, render: (account) => <Text numberOfLines={1} style={styles.cellText}>{account.email || '—'}</Text> },
    { key: 'isAdmin', label: 'Quản trị viên', width: scaleColumnWidth(100), sortValue: (account) => account.isAdmin, render: (account) => <Text style={styles.cellText}>{account.isAdmin ? 'Có' : 'Không'}</Text> },
    {
      key: 'status', label: 'Trạng thái', width: scaleColumnWidth(105),
      sortValue: (account) => ACCOUNT_STATUS_LABEL[account.status],
      render: (account) => <StatusChip
        label={ACCOUNT_STATUS_LABEL[account.status]}
        colorName={account.status === ACCOUNT_STATUSES[0] ? 'green' : 'gray'}
        style={{ backgroundColor: account.status === ACCOUNT_STATUSES[0] ? '#DCFCE7' : '#E5E7EB' }}
        textStyle={{ color: account.status === ACCOUNT_STATUSES[0] ? '#166534' : '#8A8A8A' }}
      />,
    },
    {
      key: 'actions', label: 'Thao tác', width: scaleColumnWidth(360),
      render: (account) => <View style={styles.actionsCell}>
        {account.status === ACCOUNT_STATUSES[0] ? <>
          <Pressable accessibilityRole="button" onPress={() => editAccount(account)}><Text style={styles.rowAction}>Sửa</Text></Pressable>
          <Pressable accessibilityRole="button" onPress={() => requestLock(account)}><Text style={styles.rowAction}>Khóa</Text></Pressable>
          <Pressable accessibilityRole="button" disabled={resetPassword.isPending} onPress={() => void resetAccountPassword(account)}><Text style={styles.rowAction}>Đặt lại mật khẩu</Text></Pressable>
        </> : null}
        <Pressable accessibilityRole="button" onPress={() => viewProjectHistory(account)}><Text style={styles.rowAction}>Lịch sử dự án</Text></Pressable>
      </View>,
    },
  ];

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={[styles.heading, isPhone && styles.headingPhone]}>
        <Text style={styles.title}>{SCREEN?.name ?? 'Tài khoản'}</Text>
        <Pressable accessibilityRole="button" onPress={startCreate} style={[styles.createButton, isPhone && styles.createButtonPhone]}>
          <Text style={styles.createButtonText}>Tạo tài khoản</Text>
        </Pressable>
      </View>

      <View style={styles.filters}>
        <AccountFilter
          fullWidth={isPhone}
          label="Quản trị viên"
          value={adminFilter}
          options={[
            { value: 'ALL', label: 'Tất cả' },
            { value: 'ADMIN', label: 'Có' },
            { value: 'USER', label: 'Không' },
          ]}
          onChange={(value) => { setAdminFilter(value); setPage(1); }}
        />
        <AccountFilter
          fullWidth={isPhone}
          label="Dự án"
          value={projectFilter}
          options={[
            { value: 'ALL', label: 'Tất cả dự án' },
            ...projects.map((project) => ({ value: String(project.id), label: `${project.code} · ${project.name}` })),
          ]}
          onChange={(value) => { setProjectFilter(value); setPage(1); }}
        />
        <View style={[styles.filterGroup, styles.searchGroup, isPhone && styles.filterGroupFull]}>
          <Text style={styles.filterLabel}>Tìm</Text>
          <TextInput
            accessibilityLabel="Họ tên hoặc tên đăng nhập"
            value={search}
            onChangeText={(value) => { setSearch(value); setPage(1); }}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            placeholder="Họ tên hoặc tên đăng nhập"
            style={[styles.search, styles.searchFill, searchFocused && styles.searchFocused]}
          />
        </View>
      </View>

      <RetainedListTabs value={view} counts={accountViewCounts} labels={accountViewLabels} onChange={(next) => { setView(next); setPage(1); }} />
      {view === 'OPEN' ? <ProcessedListSearchHint query={search} counts={accountViewCounts} onView={() => { setView('PROCESSED'); setPage(1); }} /> : null}

      {projectsQuery.error ? <Text accessibilityRole="alert" style={styles.error}>{projectsQuery.error instanceof Error ? projectsQuery.error.message : 'Không tải được danh sách dự án.'}</Text> : null}
      {accountsQuery.error ? <Text accessibilityRole="alert" style={styles.error}>{accountsQuery.error instanceof Error ? accountsQuery.error.message : 'Không tải được danh sách tài khoản.'}</Text> : null}
      {message ? <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text> : null}

        {useAccountCards ? (
          <View style={styles.cardList}>
            {visibleAccounts.length ? visibleAccounts.map((account) => (
              <View key={account.id} style={[styles.accountCard, account.status === ACCOUNT_STATUSES[1] && styles.processedRow]}>
                <View style={styles.cardHead}>
                  <View style={styles.cardIdentity}>
                    <Text style={styles.cardName}>{account.fullName}</Text>
                    <Text style={styles.cardSubtitle}>{account.phone}</Text>
                  </View>
                  <StatusChip
                    label={ACCOUNT_STATUS_LABEL[account.status]}
                    colorName={account.status === ACCOUNT_STATUSES[0] ? 'green' : 'gray'}
                    style={{ backgroundColor: account.status === ACCOUNT_STATUSES[0] ? '#DCFCE7' : '#E5E7EB' }}
                    textStyle={{ color: account.status === ACCOUNT_STATUSES[0] ? '#166534' : '#8A8A8A' }}
                  />
                </View>
                <View style={styles.cardDetails}>
                  <View style={styles.cardField}>
                    <Text style={styles.cardLabel}>Chức danh</Text>
                    <Text style={styles.cellText}>{account.jobTitle || '—'}</Text>
                  </View>
                  <View style={styles.cardField}>
                    <Text style={styles.cardLabel}>Email</Text>
                    <Text style={styles.cellText}>{account.email || '—'}</Text>
                  </View>
                  <View style={styles.cardField}>
                    <Text style={styles.cardLabel}>Quản trị viên</Text>
                    <Text style={styles.cellText}>{account.isAdmin ? 'Có' : 'Không'}</Text>
                  </View>
                </View>
                <View style={[styles.actionsCell, styles.cardActions]}>
                  {account.status === ACCOUNT_STATUSES[0] ? <>
                    <Pressable accessibilityRole="button" onPress={() => editAccount(account)}><Text style={styles.rowAction}>Sửa</Text></Pressable>
                    <Pressable accessibilityRole="button" onPress={() => requestLock(account)}><Text style={styles.rowAction}>Khóa</Text></Pressable>
                    <Pressable accessibilityRole="button" disabled={resetPassword.isPending} onPress={() => void resetAccountPassword(account)}><Text style={styles.rowAction}>Đặt lại mật khẩu</Text></Pressable>
                  </> : null}
                  <Pressable accessibilityRole="button" onPress={() => viewProjectHistory(account)}><Text style={styles.rowAction}>Lịch sử dự án</Text></Pressable>
                </View>
              </View>
            )) : (
              <View style={styles.cardEmpty}>
                <Text style={styles.emptyText}>{accountsQuery.isLoading ? 'Đang tải danh sách tài khoản…' : 'Không có tài khoản phù hợp.'}</Text>
              </View>
            )}
          </View>
        ) : (
            <View style={[styles.tableFrame, { width: tableWidth }]}>
              <DataTable
                columns={columns}
                rows={accounts}
                tableWidth={tableContentWidth}
                getRowKey={(account) => account.id}
                getRowOpacity={(account) => account.status === ACCOUNT_STATUSES[1] ? 0.55 : 1}
                emptyLabel={accountsQuery.isLoading ? 'Đang tải danh sách tài khoản…' : 'Không có tài khoản phù hợp.'}
              />
            </View>
        )}
        <View style={[styles.pagination, isPhone && styles.paginationPhone]}>
          <Text style={styles.paginationText}>{firstAccount}–{lastAccount} trên {accountPage.total}</Text>
          <Pressable accessibilityRole="button" disabled={page <= 1} onPress={() => setPage((current) => Math.max(1, current - 1))}>
            <Text style={[styles.paginationText, page <= 1 && styles.disabledText]}>‹ Trước</Text>
          </Pressable>
          <Text style={styles.paginationText}>Trang {page}</Text>
          <Pressable accessibilityRole="button" disabled={page >= pageCount} onPress={() => setPage((current) => Math.min(pageCount, current + 1))}>
            <Text style={[styles.paginationText, page >= pageCount && styles.disabledText]}>Sau ›</Text>
          </Pressable>
        </View>

      <ConfirmDialog
        visible={showLock}
        title={`Khóa tài khoản ${selected?.fullName ?? ''}?`}
        message={holdingLines}
        requireReason
        noteLabel="Lý do khóa"
        onCancel={() => { setShowLock(false); setSelected(null); }}
        onConfirm={(reason) => void lock(reason)}
      />

      <Modal transparent visible={showProjectHistory} animationType="fade" onRequestClose={() => { setShowProjectHistory(false); setSelected(null); }}>
        <View style={[styles.overlay, isPhone && styles.overlayPhone]}>
          <View style={[styles.dialog, styles.historyDialog, isPhone && styles.dialogPhone]}>
            <Text style={styles.dialogTitle}>Lịch sử dự án · {selected?.fullName ?? ''}</Text>
            {holdingsQuery.isLoading ? <Text style={styles.dialogText}>Đang tải lịch sử dự án…</Text> : null}
            {holdingsQuery.error ? <Text accessibilityRole="alert" style={styles.error}>{holdingsQuery.error instanceof Error ? holdingsQuery.error.message : 'Không tải được lịch sử dự án.'}</Text> : null}
            {!holdingsQuery.isLoading && !holdingsQuery.error && holdings?.projectHistory.length === 0
              ? <Text style={styles.dialogText}>Tài khoản chưa có vai trò trong dự án nào.</Text>
              : null}
            <ScrollView style={styles.historyList} contentContainerStyle={styles.historyListContent}>
              {holdings?.projectHistory.map((membership) => (
                <View key={membership.memberId} style={styles.historyItem}>
                  <Text style={styles.historyProject}>{membership.projectCode} · {membership.projectName}</Text>
                  <Text style={styles.dialogText}>{ROLE_LABEL[membership.role as keyof typeof ROLE_LABEL] ?? membership.role}</Text>
                  <Text style={styles.historyDates}>Từ {fmtDate(membership.validFrom)} · Đến {membership.validTo ? fmtDate(membership.validTo) : 'Hiện tại'}</Text>
                </View>
              ))}
            </ScrollView>
            <View style={styles.dialogActions}>
              <Pressable accessibilityRole="button" onPress={() => { setShowProjectHistory(false); setSelected(null); }} style={styles.secondaryButton}>
                <Text style={styles.secondaryButtonText}>Đóng</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <Modal transparent visible={showCreate || showEdit} animationType="fade" onRequestClose={() => { setShowCreate(false); setShowEdit(false); setSelected(null); }}>
        <View style={[styles.overlay, isPhone && styles.overlayPhone]}>
          <View style={[styles.dialog, styles.createDialog, isPhone && styles.dialogPhone]}>
            <Text style={styles.dialogTitle}>{showCreate ? 'Tạo tài khoản' : `Sửa tài khoản ${selected?.fullName ?? ''}`}</Text>
            <ScrollView style={styles.createFields} contentContainerStyle={styles.createFieldsContent} keyboardShouldPersistTaps="handled">
              <Controller control={form.control} name="fullName" render={({ field, fieldState }) => <Field label="Họ tên" required placeholder="Nhập họ tên" value={field.value} onChangeText={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} style={[styles.modalInput, fieldState.error && styles.invalidInput]} />} />
              <Controller control={form.control} name="phone" render={({ field, fieldState }) => <Field label="Số điện thoại (tên đăng nhập)" required keyboardType="phone-pad" placeholder="Nhập số điện thoại" value={field.value} onChangeText={(value) => { field.onChange(value); setMessage(null); }} onBlur={field.onBlur} error={fieldState.error?.message} style={[styles.modalInput, fieldState.error && styles.invalidInput]} />} />
              <Controller control={form.control} name="email" render={({ field, fieldState }) => <Field label="Email" keyboardType="email-address" autoCapitalize="none" placeholder="Nhập email (không bắt buộc)" value={field.value ?? ''} onChangeText={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} style={[styles.modalInput, fieldState.error && styles.invalidInput]} />} />
              <Controller control={form.control} name="jobTitle" render={({ field, fieldState }) => <Field label="Chức danh" placeholder="Nhập chức danh" value={field.value ?? ''} onChangeText={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} style={[styles.modalInput, fieldState.error && styles.invalidInput]} />} />
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: form.watch('isAdmin') ?? false }}
                onPress={() => form.setValue('isAdmin', !form.getValues('isAdmin'))}
                style={styles.adminToggle}
              >
                <Text style={styles.adminToggleText}>{form.watch('isAdmin') ? '✓  Là Quản trị viên' : 'Là Quản trị viên'}</Text>
              </Pressable>
              {message ? <Text accessibilityRole="alert" style={styles.error}>{message}</Text> : null}
            </ScrollView>
            <Text style={styles.formNote}>{showCreate ? 'Lưu xong, hệ thống tạo mật khẩu tạm và hiển thị một lần.' : 'Tên đăng nhập là số điện thoại. Mọi lần sửa được ghi vào lịch sử thay đổi (giá trị cũ → mới).'}</Text>
            <View style={styles.dialogActions}>
              <Pressable accessibilityRole="button" onPress={() => { setShowCreate(false); setShowEdit(false); setSelected(null); setMessage(null); }} style={styles.secondaryButton}><Text style={styles.secondaryButtonText}>Quay lại</Text></Pressable>
              <Pressable accessibilityRole="button" disabled={createAccount.isPending || updateAccount.isPending} onPress={form.handleSubmit(save)} style={[styles.primaryButton, (createAccount.isPending || updateAccount.isPending) && styles.disabled]}><Text style={styles.primaryButtonText}>{createAccount.isPending || updateAccount.isPending ? 'Đang lưu…' : 'Lưu'}</Text></Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <Modal transparent visible={Boolean(temporaryAccount)} animationType="fade" onRequestClose={() => setTemporaryAccount(null)}>
        <View style={styles.overlay}><View style={[styles.dialog, styles.passwordDialog]}>
          <Text style={styles.successTitle}>{temporaryAccount?.heading}</Text>
          <Text style={styles.dialogText}>Tên đăng nhập: {temporaryAccount?.phone}</Text>
          <Text style={styles.dialogText}>Mật khẩu tạm, chỉ hiển thị một lần:</Text>
          <Text selectable accessibilityLabel="Mật khẩu tạm" style={styles.password}>{temporaryAccount?.password}</Text>
          <Text style={styles.passwordNote}>Người dùng phải đổi mật khẩu ở lần đăng nhập đầu.</Text>
          {copiedPassword ? <Text accessibilityLiveRegion="polite" style={styles.copiedNote}>Đã sao chép mật khẩu tạm.</Text> : null}
          {copyMessage ? <Text style={styles.passwordNote}>{copyMessage}</Text> : null}
          <View style={styles.dialogActions}>
            <Pressable accessibilityRole="button" onPress={() => void copyTemporaryPassword()} style={styles.secondaryButton}><Text style={styles.secondaryButtonText}>Sao chép</Text></Pressable>
            <Pressable accessibilityRole="button" onPress={() => { setTemporaryAccount(null); setCopiedPassword(false); setCopyMessage(null); }} style={styles.primaryButton}><Text style={styles.primaryButtonText}>Xong</Text></Pressable>
          </View>
        </View></View>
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
  filterInput: { width: '100%', minHeight: 36, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 12, borderWidth: 1, borderColor: '#D4D4D4', borderRadius: 8, backgroundColor: '#FFFFFF', outlineWidth: 0 },
  filterInputFocused: { borderColor: '#1D4ED8' },
  filterInputFull: { minHeight: 40 },
    filterValue: { flex: 1, color: '#1A1A1A', fontFamily: 'Arial', fontSize: 14, lineHeight: 20 },
    filterArrow: { color: '#5C5C5C', fontFamily: 'Arial', fontSize: 12, lineHeight: 16 },
    filterArrowFocused: { color: '#1D4ED8' },
  filterOverlay: { flex: 1, backgroundColor: 'transparent' },
  filterOverlayTap: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  filterOptions: { position: 'absolute', flexGrow: 0, flexShrink: 1, borderWidth: 1, borderColor: '#D4D4D4', borderRadius: 8, backgroundColor: '#FFFFFF', shadowColor: '#000000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.16, shadowRadius: 12, elevation: 6 },
  filterOptionsContent: { paddingVertical: 4 },
    filterOption: { minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, borderBottomWidth: 1, borderColor: '#E5E7EB' },
  filterOptionSelected: { backgroundColor: '#EFF6FF' },
  filterOptionLast: { borderBottomWidth: 0 },
  filterOptionTextSelected: { color: '#1D4ED8', fontWeight: '600' },
  filterCheckmark: { color: '#1D4ED8', fontFamily: 'Arial', fontSize: 14, lineHeight: 20, fontWeight: '700' },
    search: { width: 200, minHeight: 36, paddingVertical: 8, paddingHorizontal: 12, borderWidth: 1, borderColor: '#D4D4D4', borderRadius: 8, backgroundColor: '#FFFFFF', color: '#1A1A1A', fontFamily: 'Arial', fontSize: 14, lineHeight: 20, outlineWidth: 0 },
  searchFocused: { borderColor: '#1D4ED8' },
  searchFill: { width: '100%' },
    error: { color: '#991B1B', fontFamily: 'Arial', fontSize: 14, lineHeight: 20 },
    message: { color: '#166534', fontFamily: 'Arial', fontSize: 14, lineHeight: 20 },
    cellText: { color: '#1A1A1A', fontFamily: 'Arial', fontSize: 14, lineHeight: 20 },
  actionsCell: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  cardList: { width: '100%', gap: 12 },
  accountCard: { width: '100%', gap: 14, padding: 16, borderWidth: 1, borderColor: '#D4D4D4', borderRadius: 10, backgroundColor: '#FFFFFF' },
  processedRow: { opacity: 0.55 },
  cardHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  cardIdentity: { flex: 1, minWidth: 0, gap: 4 },
  cardName: { color: '#1A1A1A', fontFamily: 'Arial', fontSize: 16, lineHeight: 22, fontWeight: '600' },
  cardSubtitle: { color: '#5C5C5C', fontFamily: 'Arial', fontSize: 14, lineHeight: 20 },
  cardDetails: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  cardField: { flexGrow: 1, flexBasis: 160, minWidth: 0, gap: 4 },
  cardLabel: { color: '#5C5C5C', fontFamily: 'Arial', fontSize: 12, lineHeight: 16 },
  cardActions: { flexWrap: 'wrap', rowGap: 8, paddingTop: 12, borderTopWidth: 1, borderColor: '#E5E7EB' },
  cardEmpty: { minHeight: 96, justifyContent: 'center', borderWidth: 1, borderColor: '#D4D4D4', borderRadius: 10, backgroundColor: '#FFFFFF' },
  tableFrame: { borderWidth: 1, borderColor: '#D4D4D4', borderRadius: 8, overflow: 'hidden', backgroundColor: '#FFFFFF' },
  emptyText: { paddingHorizontal: 12, color: '#5C5C5C', fontFamily: 'Arial', fontSize: 14, lineHeight: 20 },
    rowAction: { color: '#1D4ED8', fontFamily: 'Arial', fontSize: 14, lineHeight: 20 },
  pagination: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 16 },
  paginationPhone: { width: '100%', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10, columnGap: 8 },
    paginationText: { color: '#5C5C5C', fontFamily: 'Arial', fontSize: 14, lineHeight: 20 },
  disabledText: { color: '#8A8A8A' },
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0,0,0,0.45)' },
  overlayPhone: { padding: 12 },
  dialog: { width: '100%', maxWidth: 480, gap: 16, padding: 24, borderRadius: 12, backgroundColor: '#FFFFFF', shadowColor: '#000000', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.18, shadowRadius: 24, elevation: 8 },
  historyDialog: { maxWidth: 620, maxHeight: '90%' },
  historyList: { flexShrink: 1, minHeight: 40 },
  historyListContent: { gap: 8 },
  historyItem: { gap: 4, padding: 12, borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 8, backgroundColor: '#FFFFFF' },
  historyProject: { color: '#1A1A1A', fontFamily: 'Arial', fontSize: 14, lineHeight: 20, fontWeight: '600' },
  historyDates: { color: '#5C5C5C', fontFamily: 'Arial', fontSize: 13, lineHeight: 18 },
  dialogPhone: { padding: 16 },
  createDialog: { maxWidth: 560, maxHeight: '90%' },
  passwordDialog: { maxWidth: 480 },
  createFields: { flexShrink: 1 },
  createFieldsContent: { gap: 16, paddingBottom: 4, paddingHorizontal: 2 },
    modalInput: { minHeight: 36, paddingVertical: 8, paddingHorizontal: 12, borderColor: '#D4D4D4', borderRadius: 8, color: '#1A1A1A', fontFamily: 'Arial', fontSize: 14, lineHeight: 20, outlineWidth: 0 },
  invalidInput: { borderColor: '#991B1B' },
  adminToggle: { minHeight: 36, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, borderWidth: 1, borderColor: '#D4D4D4', borderRadius: 8, backgroundColor: '#FFFFFF' },
    adminToggleText: { color: '#1A1A1A', fontFamily: 'Arial', fontSize: 14, lineHeight: 20, fontWeight: '600' },
    formNote: { color: '#5C5C5C', fontFamily: 'Arial', fontSize: 14, lineHeight: 20 },
    dialogTitle: { color: '#1A1A1A', fontFamily: 'Arial', fontSize: 16, lineHeight: 24, fontWeight: '600' },
    successTitle: { color: '#1A1A1A', fontFamily: 'Arial', fontSize: 14, lineHeight: 20, fontWeight: '600' },
    dialogText: { color: '#1A1A1A', fontFamily: 'Arial', fontSize: 14, lineHeight: 20 },
    password: { color: '#1A1A1A', fontFamily: 'Arial', fontSize: 14, lineHeight: 20, fontWeight: '600', padding: 12, borderRadius: 8, backgroundColor: '#F3F4F6' },
    passwordNote: { color: '#5C5C5C', fontFamily: 'Arial', fontSize: 12, lineHeight: 16 },
    copiedNote: { color: '#166534', fontFamily: 'Arial', fontSize: 12, lineHeight: 16 },
  dialogActions: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 8 },
  primaryButton: { minHeight: 36, minWidth: 56, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, borderWidth: 1, borderColor: '#1D4ED8', borderRadius: 8, backgroundColor: '#1D4ED8' },
    primaryButtonText: { color: '#FFFFFF', fontFamily: 'Arial', fontSize: 14, lineHeight: 20, fontWeight: '600' },
  secondaryButton: { minHeight: 36, minWidth: 56, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, borderWidth: 1, borderColor: '#D4D4D4', borderRadius: 8, backgroundColor: '#FFFFFF' },
    secondaryButtonText: { color: '#1A1A1A', fontFamily: 'Arial', fontSize: 14, lineHeight: 20, fontWeight: '600' },
  disabled: { opacity: 0.55 },
});
