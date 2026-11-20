// MH-W04 Danh sách dự án
import { useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { COMMANDS, MESSAGES, PROJECT_STATUS_LABEL, SCREENS } from '@vinacon/shared';
import { Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { z } from 'zod';
import { ApiClientError } from '../../src/api/client';
import { useCmd, useQ } from '../../src/api/hooks';
import { Button } from '../../src/ui/Button';
import { DataTable, type DataColumn } from '../../src/ui/DataTable';
import { Field } from '../../src/ui/Field';
import { SelectField } from '../../src/ui/SelectField';
import { StatusChip } from '../../src/ui/StatusChip';
import { color, font } from '../../src/ui/theme';

const SCREEN = SCREENS.find((screen) => screen.code === 'MH-W04')!;
const projectCreateSchema = COMMANDS.PROJECT_CREATE.input;
const projectReplaceSchema = COMMANDS.PROJECT_REPLACE_MANAGER.input;
const accountOptionsSchema = z.array(z.object({ id: z.number(), fullName: z.string(), jobTitle: z.string().nullable() }));
const projectListSchema = z.array(z.object({
  id: z.number(),
  code: z.string(),
  name: z.string(),
  status: z.enum(['PREPARING', 'ACTIVE', 'SUSPENDED', 'CLOSED']),
  investor: z.string().nullable(),
  plannedStartDate: z.string().nullable(),
  plannedEndDate: z.string().nullable(),
  managerName: z.string().nullable(),
}));
const projectMembersSchema = z.array(z.object({ memberId: z.number(), accountId: z.number(), role: z.string(), fullName: z.string() }));
type CreateValues = z.input<typeof projectCreateSchema>;
type ProjectReplaceValues = z.input<typeof projectReplaceSchema>;
type AccountOption = z.infer<typeof accountOptionsSchema>[number];
type ProjectRow = z.infer<typeof projectListSchema>[number];

export default function ProjectsScreen() {
  const { width } = useWindowDimensions();
  const isPhone = width < 640;
  const useProjectCards = width < 1438;
  const tableWidth = Math.max(1150, width - 288);
  const tableContentWidth = tableWidth - 2;
  const scaleColumnWidth = (baseWidth: number) => baseWidth * (tableContentWidth / 1150);
  const [page, setPage] = useState(1);
  const [showCreate, setShowCreate] = useState(false);
  const [replacingProject, setReplacingProject] = useState<ProjectRow | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [createCodeError, setCreateCodeError] = useState<string | undefined>();
  const [replaceError, setReplaceError] = useState<string | undefined>();

  const projectsQuery = useQ('PROJECTS', {});
  const accountOptionsQuery = useQ('ACCOUNT_OPTIONS', {});
  const projectMembersQuery = useQ('PROJECT_MEMBERS', { projectId: replacingProject?.id ?? 1 }, { enabled: Boolean(replacingProject) });
  const createProject = useCmd('PROJECT_CREATE', { invalidate: ['PROJECTS', 'ME'] });
  const replaceManager = useCmd('PROJECT_REPLACE_MANAGER', { invalidate: ['PROJECTS', 'PROJECT_MEMBERS', 'ME'] });
  const createForm = useForm<CreateValues>({
    resolver: zodResolver(projectCreateSchema),
    defaultValues: { code: '', name: '', managerAccountId: 0 },
  });
  const replaceForm = useForm<ProjectReplaceValues>({
    resolver: zodResolver(projectReplaceSchema),
    defaultValues: { projectId: 1, newManagerAccountId: 0 },
  });

  const projectsResult = useMemo(() => projectListSchema.safeParse(projectsQuery.data), [projectsQuery.data]);
  const projects = projectsResult.success ? projectsResult.data : [];
  const accountResult = useMemo(() => accountOptionsSchema.safeParse(accountOptionsQuery.data), [accountOptionsQuery.data]);
  const accounts = accountResult.success ? accountResult.data : [];
  const membersResult = useMemo(() => projectMembersSchema.safeParse(projectMembersQuery.data), [projectMembersQuery.data]);
  const projectMembers = membersResult.success ? membersResult.data : [];
  const currentManagers = projectMembers.filter((member) => member.role === 'PROJECT_MANAGER');
  const currentManagerIds = new Set(currentManagers.map((member) => member.accountId));
  const managerOptions = accounts
    .filter((account) => !currentManagerIds.has(account.id))
      .map((account) => ({ value: String(account.id), label: accountOptionLabel(account) }));

  const pageSize = 10;
  const pageCount = Math.max(1, Math.ceil(projects.length / pageSize));
  const visibleProjects = projects.slice((page - 1) * pageSize, page * pageSize);
  const firstProject = projects.length ? (page - 1) * pageSize + 1 : 0;
  const lastProject = Math.min(page * pageSize, projects.length);

  const columns: DataColumn<ProjectRow>[] = [
    { key: 'code', label: 'Mã', width: scaleColumnWidth(70), sortValue: (row) => row.code, render: (project) => <Text numberOfLines={1} style={styles.cellText}>{project.code}</Text> },
    { key: 'name', label: 'Tên dự án', width: scaleColumnWidth(180), sortValue: (row) => row.name, render: (project) => <Text numberOfLines={1} style={styles.cellText}>{project.name}</Text> },
    { key: 'investor', label: 'Chủ đầu tư', width: scaleColumnWidth(230), sortValue: (row) => row.investor, render: (project) => <Text numberOfLines={1} style={styles.cellText}>{project.investor ?? MESSAGES.EMPTY}</Text> },
    { key: 'dates', label: 'Thời gian', width: scaleColumnWidth(180), sortValue: (row) => row.plannedStartDate, render: (project) => <Text numberOfLines={1} style={styles.cellText}>{formatRange(project.plannedStartDate, project.plannedEndDate)}</Text> },
    { key: 'manager', label: 'Quản lý dự án', width: scaleColumnWidth(160), sortValue: (row) => row.managerName, render: (project) => <Text numberOfLines={1} style={styles.cellText}>{project.managerName ?? MESSAGES.EMPTY}</Text> },
    {
      key: 'status', label: 'Trạng thái', width: scaleColumnWidth(170),
      sortValue: (row) => PROJECT_STATUS_LABEL[row.status],
      render: (project) => <StatusChip label={PROJECT_STATUS_LABEL[project.status]} colorName={statusColor(project.status)} textStyle={styles.statusText} />,
    },
    {
      key: 'actions', label: 'Thao tác', width: scaleColumnWidth(160),
      render: (project) => project.status === 'CLOSED' ? null : (
        <Pressable accessibilityRole="link" onPress={() => startReplace(project)}>
          <Text numberOfLines={1} style={styles.link}>{COMMANDS.PROJECT_REPLACE_MANAGER.title}</Text>
        </Pressable>
      ),
    },
  ];

  function startCreate() {
    setMessage(null);
    setCreateCodeError(undefined);
    createForm.reset({ code: '', name: '', managerAccountId: 0 });
    setShowCreate(true);
  }

  function startReplace(project: ProjectRow) {
    setMessage(null);
    setReplaceError(undefined);
    setReplacingProject(project);
    replaceForm.reset({ projectId: project.id, newManagerAccountId: 0 });
  }

  function closeCreate() {
    setShowCreate(false);
    setCreateCodeError(undefined);
  }

  async function saveCreate(values: CreateValues) {
    setMessage(null);
    setCreateCodeError(undefined);
    try {
      await createProject.mutateAsync(values);
      closeCreate();
      setMessage('Đã tạo dự án.');
    } catch (error) {
      if (error instanceof ApiClientError && error.body.error.rule === 'uq_project_code') {
        setCreateCodeError(`Mã ${values.code} đã có. Nhập mã khác.`);
      } else {
        setMessage(error instanceof Error ? error.message : 'Không thể tạo dự án.');
      }
    }
  }

  async function saveReplacement(values: ProjectReplaceValues) {
    const currentManager = currentManagers[0];
    if (!replacingProject || !currentManager) {
      setReplaceError('Không tải được Quản lý dự án hiện tại.');
      return;
    }
    setReplaceError(undefined);
    try {
      await replaceManager.mutateAsync({
        projectId: replacingProject.id,
        newManagerAccountId: values.newManagerAccountId,
        endMemberId: currentManager.memberId,
      });
      setReplacingProject(null);
      setMessage('Đã thay Quản lý dự án.');
    } catch (error) {
      setReplaceError(error instanceof Error ? error.message : 'Không thể thay Quản lý dự án.');
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={[styles.heading, isPhone && styles.headingPhone]}>
        <Text style={styles.title}>{SCREEN.name}</Text>
        <Button size="compact" label={COMMANDS.PROJECT_CREATE.title} onPress={startCreate} />
      </View>
      {message ? <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text> : null}
      {projectsQuery.error ? <Text accessibilityRole="alert" style={styles.error}>{projectsQuery.error instanceof Error ? projectsQuery.error.message : 'Không tải được danh sách dự án.'}</Text> : null}
      {accountOptionsQuery.error && showCreate ? <Text accessibilityRole="alert" style={styles.error}>Không tải được danh sách tài khoản đang Hoạt động.</Text> : null}
        {useProjectCards ? (
          <View style={styles.cardList}>
            {visibleProjects.length ? visibleProjects.map((project) => (
              <View key={project.id} style={styles.projectCard}>
                <View style={styles.cardHead}>
                  <View style={styles.cardIdentity}>
                    <Text style={styles.cardCode}>Mã dự án: {project.code}</Text>
                    <Text style={styles.cardName}>{project.name}</Text>
                  </View>
                  <StatusChip label={PROJECT_STATUS_LABEL[project.status]} colorName={statusColor(project.status)} textStyle={styles.statusText} />
                </View>
                <View style={styles.cardDetails}>
                  <View style={styles.cardField}>
                    <Text style={styles.cardLabel}>Chủ đầu tư</Text>
                    <Text style={styles.cellText}>{project.investor ?? MESSAGES.EMPTY}</Text>
                  </View>
                  <View style={styles.cardField}>
                    <Text style={styles.cardLabel}>Thời gian</Text>
                    <Text style={styles.cellText}>{formatRange(project.plannedStartDate, project.plannedEndDate)}</Text>
                  </View>
                  <View style={styles.cardField}>
                    <Text style={styles.cardLabel}>Quản lý dự án</Text>
                    <Text style={styles.cellText}>{project.managerName ?? MESSAGES.EMPTY}</Text>
                  </View>
                </View>
                {project.status === 'CLOSED' ? null : (
                  <Pressable accessibilityRole="link" onPress={() => startReplace(project)} style={styles.cardAction}>
                    <Text style={styles.link}>{COMMANDS.PROJECT_REPLACE_MANAGER.title}</Text>
                  </Pressable>
                )}
              </View>
            )) : (
              <View style={styles.cardEmpty}>
                <Text style={styles.emptyText}>{projectsQuery.isLoading ? 'Đang tải danh sách dự án…' : 'Không có dự án.'}</Text>
              </View>
            )}
          </View>
        ) : (
          <View style={styles.tableFrame}>
            <DataTable
              columns={columns}
              rows={projects}
              pagination={{ page, pageSize, onSort: () => setPage(1) }}
              tableWidth={tableContentWidth}
              getRowKey={(project) => project.id}
              emptyLabel={projectsQuery.isLoading ? 'Đang tải danh sách dự án…' : 'Không có dự án.'}
            />
          </View>
        )}
      <View style={[styles.pagination, isPhone && styles.paginationPhone]}>
        <Text style={styles.paginationText}>{firstProject}–{lastProject} trên {projects.length}</Text>
        <Pressable accessibilityRole="button" disabled={page <= 1} onPress={() => setPage((value) => Math.max(1, value - 1))}>
          <Text style={[styles.paginationText, page <= 1 && styles.disabledText]}>‹ Trước</Text>
        </Pressable>
        <Text style={styles.paginationText}>Trang {page}</Text>
        <Pressable accessibilityRole="button" disabled={page >= pageCount} onPress={() => setPage((value) => Math.min(pageCount, value + 1))}>
          <Text style={[styles.paginationText, page >= pageCount && styles.disabledText]}>Sau ›</Text>
        </Pressable>
      </View>

      <Modal transparent visible={showCreate} animationType="fade" onRequestClose={closeCreate}>
        <View style={styles.overlay}>
          <View style={[styles.dialog, isPhone && styles.dialogPhone]}>
            <Text style={styles.dialogTitle}>{COMMANDS.PROJECT_CREATE.title}</Text>
            <ScrollView style={styles.formFields} contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
              <Controller control={createForm.control} name="code" render={({ field, fieldState }) => (
                <Field label="Mã dự án" required placeholder="Nhập mã" value={field.value} onChangeText={(value) => { field.onChange(value); setCreateCodeError(undefined); }} onBlur={field.onBlur} error={createCodeError ?? fieldState.error?.message} style={styles.compactInput} />
              )} />
              <Controller control={createForm.control} name="name" render={({ field, fieldState }) => (
                <Field label="Tên dự án" required placeholder="Nhập tên" value={field.value} onChangeText={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} style={styles.compactInput} />
              )} />
              <Controller control={createForm.control} name="managerAccountId" render={({ field, fieldState }) => (
                <SelectField
                  label="Quản lý dự án"
                  required
                  value={field.value ? String(field.value) : ''}
                    options={accounts.map((account) => ({ value: String(account.id), label: accountOptionLabel(account) }))}
                  placeholder="Chọn tài khoản đang Hoạt động"
                  onChange={(value) => field.onChange(Number(value))}
                  error={fieldState.error?.message}
                  style={styles.compactInput}
                />
              )} />
              <Text style={styles.note}>Dự án mới ở trạng thái Đang chuẩn bị. Quản lý dự án nhập địa điểm, chủ đầu tư, ngày và mô tả ở Thông tin dự án.</Text>
              {accountOptionsQuery.error ? <Text accessibilityRole="alert" style={styles.error}>Không tải được tài khoản đang Hoạt động.</Text> : null}
              {message && showCreate ? <Text accessibilityRole="alert" style={styles.error}>{message}</Text> : null}
            </ScrollView>
            <View style={styles.dialogActions}>
              <Button kind="secondary" size="compact" label="Quay lại" onPress={closeCreate} />
              <Button size="compact" label={createProject.isPending ? 'Đang lưu…' : 'Lưu'} disabled={createProject.isPending || !accounts.length} onPress={createForm.handleSubmit(saveCreate)} />
            </View>
          </View>
        </View>
      </Modal>

      <Modal transparent visible={Boolean(replacingProject)} animationType="fade" onRequestClose={() => setReplacingProject(null)}>
        <View style={styles.overlay}>
          <View style={[styles.dialog, styles.replaceDialog, isPhone && styles.dialogPhone]}>
            <Text style={styles.dialogTitle}>
              {COMMANDS.PROJECT_REPLACE_MANAGER.title} – {replacingProject?.code} {replacingProject?.name}
            </Text>
            <View style={styles.formFields}>
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Quản lý dự án hiện tại</Text>
                <View style={[styles.compactInput, styles.disabledInput]}>
                    <Text numberOfLines={1} style={styles.managerDisabledText}>{replacingProject?.managerName ?? MESSAGES.EMPTY}</Text>
                </View>
              </View>
              <Controller control={replaceForm.control} name="newManagerAccountId" render={({ field, fieldState }) => (
                <SelectField
                  label="Quản lý dự án mới"
                  required
                  value={field.value ? String(field.value) : ''}
                  options={managerOptions}
                  placeholder="Chọn tài khoản đang Hoạt động"
                  onChange={(value) => field.onChange(Number(value))}
                  error={fieldState.error?.message}
                  style={styles.compactInput}
                />
              )} />
              <Text style={styles.note}>Người mới có quyền Quản lý dự án từ khi lưu và nhận thông báo.</Text>
              {projectMembersQuery.error ? <Text accessibilityRole="alert" style={styles.error}>Không tải được thành viên dự án.</Text> : null}
              {replaceError ? <Text accessibilityRole="alert" style={styles.error}>{replaceError}</Text> : null}
            </View>
            <View style={styles.dialogActions}>
              <Button kind="secondary" size="compact" label="Quay lại" onPress={() => setReplacingProject(null)} />
              <Button size="compact" label={replaceManager.isPending ? 'Đang lưu…' : 'Lưu'} disabled={replaceManager.isPending || projectMembersQuery.isLoading || managerOptions.length === 0} onPress={replaceForm.handleSubmit(saveReplacement)} />
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

function formatRange(start: string | null, end: string | null): string {
  return start && end ? `${fmtDate(start)} – ${fmtDate(end)}` : MESSAGES.EMPTY;
}

// Cần xác thực khi khảo sát thực tế: “role” ở danh sách này là Chức danh hay vai trò thành viên dự án?
// Tạm hiển thị Chức danh theo trường jobTitle của hợp đồng ACCOUNT_OPTIONS.
function accountOptionLabel(account: AccountOption): string {
  const jobTitle = account.jobTitle?.trim();
  return `${account.fullName} · ${jobTitle || 'Chưa có chức danh'}`;
}

function fmtDate(value: string): string {
  const [year, month, day] = value.slice(0, 10).split('-');
  return `${day}/${month}/${year}`;
}

function statusColor(status: ProjectRow['status']): 'yellow' | 'blue' | 'orange' | 'gray' {
  if (status === 'PREPARING') return 'yellow';
  if (status === 'ACTIVE') return 'blue';
  if (status === 'SUSPENDED') return 'orange';
  return 'gray';
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, gap: 16, padding: 24, backgroundColor: color.bg },
  heading: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 12 },
  headingPhone: { alignItems: 'flex-start', flexDirection: 'column' },
  title: { flex: 1, color: color.text, fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '600' },
    tableFrame: { width: '100%', borderWidth: 1, borderColor: color.border, borderRadius: 8, overflow: 'hidden', backgroundColor: color.bg },
    cardList: { width: '100%', gap: 12 },
    projectCard: { gap: 16, padding: 16, borderWidth: 1, borderColor: color.border, borderRadius: 8, backgroundColor: color.bg },
    cardHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
    cardIdentity: { flex: 1, gap: 4 },
    cardCode: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 18, fontWeight: '600' },
    cardName: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 22, fontWeight: '600' },
    cardDetails: { gap: 12 },
    cardField: { gap: 4 },
    cardLabel: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 18, fontWeight: '600' },
    cardAction: { alignSelf: 'flex-start' },
    cardEmpty: { minHeight: 96, justifyContent: 'center', padding: 16, borderWidth: 1, borderColor: color.border, borderRadius: 8 },
    emptyText: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  cellText: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  statusText: { fontFamily: font.family, fontSize: 12, lineHeight: 16 },
  link: { color: color.primary, fontFamily: font.family, fontSize: 14, fontWeight: '600', lineHeight: 20 },
  pagination: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingVertical: 8 },
  paginationPhone: { flexWrap: 'wrap' },
  paginationText: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  disabledText: { opacity: 0.45 },
  message: { color: '#166534', fontFamily: font.family, fontSize: 14 },
  error: { color: '#991B1B', fontFamily: font.family, fontSize: 13, lineHeight: 18 },
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, backgroundColor: 'rgba(0,0,0,0.45)' },
  dialog: { width: '100%', maxWidth: 520, gap: 16, padding: 24, borderRadius: 12, backgroundColor: color.bg, shadowColor: '#000000', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.18, shadowRadius: 24, elevation: 8 },
  replaceDialog: { maxWidth: 560 },
  dialogPhone: { maxHeight: '90%' },
  dialogTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  formFields: { gap: 14 },
  formContent: { gap: 14 },
  compactInput: { minHeight: 36, height: 36, paddingVertical: 6, fontSize: 14 },
  fieldGroup: { gap: 6 },
  fieldLabel: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  disabledInput: { justifyContent: 'center', borderWidth: 1, borderColor: color.border, borderRadius: 8, paddingHorizontal: 12, backgroundColor: '#E5E7EB' },
  managerDisabledText: { color: '#8A8A8A', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  note: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  dialogActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 12 },
});
