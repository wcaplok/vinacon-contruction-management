// MH-W01 Tài khoản
import { useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { z } from 'zod';
import { ACCOUNT_STATUS_LABEL, COMMANDS, ROLE_LABEL, SCREENS } from '@vinacon/shared';
import { ApiClientError } from '../../src/api/client';
import { useCmd, useQ } from '../../src/api/hooks';
import { Button } from '../../src/ui/Button';
import { ConfirmDialog } from '../../src/ui/ConfirmDialog';
import { DataTable, type DataColumn } from '../../src/ui/DataTable';
import { Field } from '../../src/ui/Field';
import { StatusChip } from '../../src/ui/StatusChip';
import { color } from '../../src/ui/theme';

const SCREEN = SCREENS.find((screen) => screen.code === 'MH-W01');
const accountCreateSchema = COMMANDS.ACCOUNT_CREATE.input;
type AccountForm = z.input<typeof accountCreateSchema>;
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
});
const holdingsSchema = z.object({
  leaderOf: z.array(z.object({ crewId: z.number(), code: z.string(), name: z.string() })),
  memberships: z.array(z.object({ projectId: z.number(), projectCode: z.string(), projectName: z.string(), role: z.string() })),
  openIssues: z.array(z.object({ projectId: z.number(), projectCode: z.string(), projectName: z.string(), count: z.number() })),
});
const passwordResultSchema = z.object({ data: z.object({ tempPassword: z.string() }) });
type AccountRow = z.infer<typeof accountListSchema>['items'][number];

export default function AccountsScreen() {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<AccountRow | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [showLock, setShowLock] = useState(false);
  const [lockReason, setLockReason] = useState('');
  const [tempPassword, setTempPassword] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const form = useForm<AccountForm>({
    resolver: zodResolver(accountCreateSchema),
    defaultValues: { fullName: '', phone: '', email: '', jobTitle: '', isAdmin: false },
  });

  const accountsQuery = useQ('ACCOUNTS', { page: 1, pageSize: 50, q: search || undefined });
  const accounts = useMemo(() => accountsQuery.data ? accountListSchema.parse(accountsQuery.data).items : [], [accountsQuery.data]);
  const holdingsQuery = useQ('ACCOUNT_HOLDINGS', { accountId: selected?.id ?? 1 }, { enabled: Boolean(selected) });
  const holdings = holdingsQuery.data ? holdingsSchema.parse(holdingsQuery.data) : null;
  const createAccount = useCmd('ACCOUNT_CREATE', { invalidate: ['ACCOUNTS'] });
  const updateAccount = useCmd('ACCOUNT_UPDATE', { invalidate: ['ACCOUNTS'] });
  const lockAccount = useCmd('ACCOUNT_LOCK', { invalidate: ['ACCOUNTS', 'ACCOUNT_HOLDINGS'] });
  const unlockAccount = useCmd('ACCOUNT_UNLOCK', { invalidate: ['ACCOUNTS'] });
  const resetPassword = useCmd('ACCOUNT_RESET_PASSWORD', { invalidate: ['ACCOUNTS'] });

  const columns: DataColumn<AccountRow>[] = [
    { key: 'name', label: 'Họ tên', width: 220, render: (row) => <Text>{row.fullName}</Text> },
    { key: 'phone', label: 'Số điện thoại', width: 140, render: (row) => <Text>{row.phone}</Text> },
    { key: 'role', label: 'Quyền', width: 140, render: (row) => <Text>{row.isAdmin ? ROLE_LABEL.ADMIN : 'Người dùng'}</Text> },
    { key: 'status', label: 'Trạng thái', width: 130, render: (row) => <StatusChip label={ACCOUNT_STATUS_LABEL[row.status]} colorName={row.status === 'ACTIVE' ? 'green' : 'gray'} /> },
  ];

  function chooseAccount(account: AccountRow) {
    setSelected(account);
    setShowCreate(false);
    setMessage(null);
    form.reset({ fullName: account.fullName, phone: account.phone, email: account.email ?? '', jobTitle: account.jobTitle ?? '', isAdmin: account.isAdmin });
  }

  function startCreate() {
    setSelected(null);
    setShowCreate(true);
    setMessage(null);
    form.reset({ fullName: '', phone: '', email: '', jobTitle: '', isAdmin: false });
  }

  async function save(values: AccountForm) {
    setMessage(null);
    try {
      const email = values.email?.trim() || undefined;
      const jobTitle = values.jobTitle?.trim() || undefined;
      if (showCreate) {
        const result = passwordResultSchema.parse(await createAccount.mutateAsync({ ...values, email, jobTitle }));
        setTempPassword(result.data.tempPassword);
        setShowCreate(false);
        form.reset({ fullName: '', phone: '', email: '', jobTitle: '', isAdmin: false });
        return;
      }
      if (!selected) return;
      await updateAccount.mutateAsync({ accountId: selected.id, ...values, email: email ?? null, jobTitle });
      setMessage('Đã cập nhật tài khoản.');
    } catch (error) {
      setMessage(error instanceof ApiClientError ? error.message : 'Không thể lưu tài khoản.');
    }
  }

  async function lock() {
    if (!selected) return;
    try {
      await lockAccount.mutateAsync({ accountId: selected.id, reason: lockReason });
      setSelected({ ...selected, status: 'LOCKED', lockReason });
      setShowLock(false);
      setLockReason('');
      setMessage('Đã khóa tài khoản.');
    } catch (error) {
      setMessage(error instanceof ApiClientError ? error.message : 'Không thể khóa tài khoản.');
    }
  }

  async function unlock() {
    if (!selected) return;
    try {
      await unlockAccount.mutateAsync({ accountId: selected.id });
      setSelected({ ...selected, status: 'ACTIVE', lockReason: null });
      setMessage('Đã mở khóa tài khoản.');
    } catch (error) {
      setMessage(error instanceof ApiClientError ? error.message : 'Không thể mở khóa tài khoản.');
    }
  }

  async function resetAccountPassword() {
    if (!selected) return;
    try {
      const result = passwordResultSchema.parse(await resetPassword.mutateAsync({ accountId: selected.id }));
      setTempPassword(result.data.tempPassword);
    } catch (error) {
      setMessage(error instanceof ApiClientError ? error.message : 'Không thể đặt lại mật khẩu.');
    }
  }

  const holdingLines = holdings ? [
    `Tổ trưởng: ${holdings.leaderOf.length ? holdings.leaderOf.map((item) => `${item.code} ${item.name}`).join(', ') : 'Không có'}`,
    `Vai trò dự án: ${holdings.memberships.length ? holdings.memberships.map((item) => `${item.projectCode} ${item.projectName} · ${ROLE_LABEL[item.role as keyof typeof ROLE_LABEL] ?? item.role}`).join('; ') : 'Không có'}`,
    `Vướng mắc đang giữ: ${holdings.openIssues.length ? holdings.openIssues.map((item) => `${item.projectCode} ${item.projectName} · ${item.count}`).join('; ') : 'Không có'}`,
  ].join('\n') : holdingsQuery.isLoading ? 'Đang tải việc đang giữ…' : 'Không có việc đang giữ.';

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={styles.heading}>
        <View><Text style={styles.title}>{SCREEN?.name ?? 'Tài khoản'}</Text><Text style={styles.subTitle}>{accountsQuery.data ? `Tổng ${accountListSchema.parse(accountsQuery.data).total} tài khoản` : 'Đang tải danh sách…'}</Text></View>
        <Button label="Tạo tài khoản" onPress={startCreate} />
      </View>
      <TextInput value={search} onChangeText={setSearch} placeholder="Tìm theo họ tên, số điện thoại, email" style={styles.search} />
      {accountsQuery.error ? <Text style={styles.error}>{accountsQuery.error instanceof Error ? accountsQuery.error.message : 'Không tải được danh sách tài khoản.'}</Text> : null}
      <View style={styles.panel}><DataTable columns={columns} rows={accounts} onRowPress={chooseAccount} /></View>

      {(showCreate || selected) ? (
        <View style={styles.panel}>
          <Text style={styles.section}>{showCreate ? 'Tạo tài khoản' : 'Thông tin tài khoản'}</Text>
          <Controller control={form.control} name="fullName" render={({ field, fieldState }) => <Field label="Họ tên" required value={field.value} onChangeText={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} />} />
          <Controller control={form.control} name="phone" render={({ field, fieldState }) => <Field label="Số điện thoại" required keyboardType="phone-pad" value={field.value} onChangeText={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} />} />
          <Controller control={form.control} name="email" render={({ field, fieldState }) => <Field label="Email" keyboardType="email-address" autoCapitalize="none" value={field.value ?? ''} onChangeText={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} />} />
          <Controller control={form.control} name="jobTitle" render={({ field, fieldState }) => <Field label="Chức danh" value={field.value ?? ''} onChangeText={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} />} />
          <View style={styles.switchRow}><Text>Quản trị viên</Text><Switch value={form.watch('isAdmin') ?? false} onValueChange={(value) => form.setValue('isAdmin', value)} /></View>
          {message ? <Text style={styles.error}>{message}</Text> : null}
          <View style={styles.actions}>
            <Button label={showCreate ? 'Tạo tài khoản' : 'Lưu thay đổi'} onPress={form.handleSubmit(save)} disabled={createAccount.isPending || updateAccount.isPending} />
            {!showCreate && selected ? <>
              <Button kind="secondary" label="Đặt lại mật khẩu" onPress={() => void resetAccountPassword()} />
              {selected.status === 'ACTIVE'
                ? <Button kind="secondary" label="Khóa tài khoản" onPress={() => { setShowLock(true); setMessage(null); }} />
                : <Button kind="secondary" label="Mở khóa" onPress={() => void unlock()} />}
            </> : null}
          </View>
        </View>
      ) : null}

      <ConfirmDialog visible={showLock} title="Khóa tài khoản" message={holdingLines} requireReason noteLabel="Lý do khóa" onCancel={() => setShowLock(false)} onConfirm={(reason) => { setLockReason(reason); void lockAccount.mutateAsync({ accountId: selected?.id ?? 0, reason }).then(() => { if (selected) setSelected({ ...selected, status: 'LOCKED', lockReason: reason }); setShowLock(false); setMessage('Đã khóa tài khoản.'); }).catch((error: unknown) => setMessage(error instanceof ApiClientError ? error.message : 'Không thể khóa tài khoản.')); }} />
      <Modal transparent visible={Boolean(tempPassword)} animationType="fade" onRequestClose={() => setTempPassword(null)}>
        <View style={styles.overlay}><View style={styles.dialog}>
          <Text style={styles.section}>Mật khẩu tạm</Text>
          <Text>Chỉ hiển thị lần này. Gửi cho người dùng qua kênh nội bộ an toàn.</Text>
          <Text selectable style={styles.password}>{tempPassword}</Text>
          <Button label="Đã lưu mật khẩu" onPress={() => setTempPassword(null)} />
        </View></View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { gap: 16, paddingBottom: 48 },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  title: { color: color.text, fontSize: 24, fontWeight: '700' },
  subTitle: { color: color.textMuted, marginTop: 4 },
  search: { minHeight: 48, paddingHorizontal: 12, borderWidth: 1, borderColor: color.border, borderRadius: 8, backgroundColor: color.bg },
  panel: { gap: 14, padding: 16, borderWidth: 1, borderColor: color.border, borderRadius: 10, backgroundColor: color.bg },
  section: { color: color.text, fontSize: 18, fontWeight: '700' },
  switchRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  error: { color: '#991B1B' },
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: color.overlay },
  dialog: { width: '100%', maxWidth: 480, gap: 16, padding: 24, borderRadius: 12, backgroundColor: color.bg },
  password: { color: color.text, fontSize: 22, fontWeight: '700', padding: 12, backgroundColor: color.bgMuted },
});
