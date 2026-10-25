// MH-W06 Thông tin dự án
import { useMemo, useState } from 'react';
import { router, useLocalSearchParams, usePathname } from 'expo-router';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { COMMANDS, MESSAGES, PROJECT_STATUS_LABEL, SCREENS, type Blocker } from '@vinacon/shared';
import { Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { z } from 'zod';
import { ApiClientError } from '../../../../src/api/client';
import { useCmd, useQ } from '../../../../src/api/hooks';
import { Button } from '../../../../src/ui/Button';
import { ConfirmDialog } from '../../../../src/ui/ConfirmDialog';
import { DateField } from '../../../../src/ui/DateField';
import { Field } from '../../../../src/ui/Field';
import { RefusalDialog } from '../../../../src/ui/RefusalDialog';
import { StatusChip } from '../../../../src/ui/StatusChip';
import { color, font } from '../../../../src/ui/theme';

const SCREEN = SCREENS.find((screen) => screen.code === 'MH-W06')!;
const ACTIONS = ['PROJECT_UPDATE', 'PROJECT_ACTIVATE', 'PROJECT_SUSPEND', 'PROJECT_RESUME', 'PROJECT_CLOSE', 'PROJECT_REOPEN'] as const;
const projectSchema = z.object({
  project: z.object({
    id: z.number(),
    code: z.string(),
    name: z.string(),
    status: z.enum(['PREPARING', 'ACTIVE', 'SUSPENDED', 'CLOSED']),
    location: z.string().nullable(),
    investor: z.string().nullable(),
    plannedStartDate: z.string().nullable(),
    plannedEndDate: z.string().nullable(),
    description: z.string().nullable(),
    managerName: z.string().nullable(),
    managers: z.array(z.object({ memberId: z.number(), accountId: z.number(), fullName: z.string() })),
    createdBy: z.number(),
    createdAt: z.string(),
  }),
  thresholds: z.object({
    acceptanceWaitHours: z.number(), dueSoonDays: z.number(), issueResolveHours: z.number(),
    reviewWaitHours: z.number(), inspectionWaitHours: z.number(), consecutiveFailLimit: z.number(), updatedAt: z.string(),
  }),
  allowedProjectActions: z.array(z.enum(ACTIONS)),
});

const dateValue = z.string().refine((value) => !value || Boolean(toIsoDate(value)), 'Ngày không hợp lệ (dd/mm/yyyy)');
const editSchema = z.object({
  name: z.string().trim().min(1, 'Bắt buộc nhập').max(200),
  location: z.string().max(255),
  investor: z.string().max(200),
  plannedStartDate: dateValue,
  plannedEndDate: dateValue,
  description: z.string().max(4000),
}).superRefine((values, context) => {
  const start = toIsoDate(values.plannedStartDate);
  const end = toIsoDate(values.plannedEndDate);
  if (start && end && end < start) {
    context.addIssue({ code: 'custom', message: 'Ngày kết thúc không được trước ngày bắt đầu', path: ['plannedEndDate'] });
  }
});

type ProjectData = z.infer<typeof projectSchema>;
type EditValues = z.input<typeof editSchema>;
type ProjectAction = typeof ACTIONS[number];

interface Refusal {
  title: string;
  message: string;
  blockers: Blocker[];
}

export default function ProjectInfoScreen() {
  const params = useLocalSearchParams<{ projectId: string }>();
  const pathname = usePathname();
  const projectId = Number(params.projectId);
  const { width } = useWindowDimensions();
  const isPhone = width < 640;
  const [showEdit, setShowEdit] = useState(false);
  const [confirmAction, setConfirmAction] = useState<ProjectAction | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<Refusal | null>(null);

  const projectQuery = useQ('PROJECT', { projectId }, { enabled: Number.isInteger(projectId) && projectId > 0 });
  const updateProject = useCmd('PROJECT_UPDATE', { invalidate: ['PROJECT', 'PROJECTS', 'ME'] });
  const activateProject = useCmd('PROJECT_ACTIVATE', { invalidate: ['PROJECT', 'PROJECTS', 'ME'] });
  const suspendProject = useCmd('PROJECT_SUSPEND', { invalidate: ['PROJECT', 'PROJECTS', 'ME'] });
  const resumeProject = useCmd('PROJECT_RESUME', { invalidate: ['PROJECT', 'PROJECTS', 'ME'] });
  const closeProject = useCmd('PROJECT_CLOSE', { invalidate: ['PROJECT', 'PROJECTS', 'ME'] });
  const reopenProject = useCmd('PROJECT_REOPEN', { invalidate: ['PROJECT', 'PROJECTS', 'ME'] });
  const form = useForm<EditValues>({
    resolver: zodResolver(editSchema),
    defaultValues: { name: '', location: '', investor: '', plannedStartDate: '', plannedEndDate: '', description: '' },
  });

  const parsed = useMemo(() => projectSchema.safeParse(projectQuery.data), [projectQuery.data]);
  const data: ProjectData | null = parsed.success ? parsed.data : null;
  const project = data?.project;
  const pending = activateProject.isPending || suspendProject.isPending || resumeProject.isPending || closeProject.isPending || reopenProject.isPending;
  const projectTabs = SCREENS.filter((screen) => ['MH-W06', 'MH-W07', 'MH-W08', 'MH-W09', 'MH-W10'].includes(screen.code));

  function openEdit() {
    if (!project) return;
    setMessage(null);
    setEditError(null);
    form.reset({
      name: project.name,
      location: project.location ?? '',
      investor: project.investor ?? '',
      plannedStartDate: fromIsoDate(project.plannedStartDate),
      plannedEndDate: fromIsoDate(project.plannedEndDate),
      description: project.description ?? '',
    });
    setShowEdit(true);
  }

  async function saveProject(values: EditValues) {
    if (!project) return;
    setEditError(null);
    setMessage(null);
    try {
      await updateProject.mutateAsync({
        projectId: project.id,
        name: values.name,
        location: values.location,
        investor: values.investor,
        plannedStartDate: toIsoDate(values.plannedStartDate) ?? null,
        plannedEndDate: toIsoDate(values.plannedEndDate) ?? null,
        description: values.description,
      });
      setShowEdit(false);
      setMessage('Đã cập nhật thông tin dự án.');
    } catch (error) {
      setEditError(error instanceof Error ? error.message : 'Không thể cập nhật thông tin dự án.');
    }
  }

  async function runProjectAction(action: ProjectAction, reason: string) {
    if (!project) return;
    setMessage(null);
    try {
      if (action === 'PROJECT_ACTIVATE') await activateProject.mutateAsync({ projectId: project.id });
      else if (action === 'PROJECT_SUSPEND') await suspendProject.mutateAsync({ projectId: project.id, reason });
      else if (action === 'PROJECT_RESUME') await resumeProject.mutateAsync({ projectId: project.id });
      else if (action === 'PROJECT_CLOSE') await closeProject.mutateAsync({ projectId: project.id, reason });
      else if (action === 'PROJECT_REOPEN') await reopenProject.mutateAsync({ projectId: project.id, reason });
      setConfirmAction(null);
      setMessage('Đã cập nhật trạng thái dự án.');
    } catch (error) {
      setConfirmAction(null);
      if (error instanceof ApiClientError && error.body.error.blockers?.length) {
        const title = action === 'PROJECT_CLOSE' ? 'Chưa kết thúc được dự án' : 'Chưa kích hoạt được dự án';
        setRefusal({ title, message: error.message, blockers: error.body.error.blockers });
      } else {
        setMessage(error instanceof Error ? error.message : 'Không thể cập nhật trạng thái dự án.');
      }
    }
  }

  function actionDetails(action: ProjectAction): { title: string; message: string; requireReason: boolean } {
    if (!project) return { title: '', message: '', requireReason: false };
    switch (action) {
      case 'PROJECT_ACTIVATE': return { title: `Kích hoạt dự án ${project.code}?`, message: 'Công việc chỉ lập được khi dự án Đang thực hiện. Kích hoạt khi đã thiết lập xong và dự án có ít nhất một QC.', requireReason: false };
      case 'PROJECT_SUSPEND': return { title: `Tạm dừng dự án ${project.code}?`, message: 'Không lập, không giao Công việc mới; Công việc đã có giữ nguyên trạng thái. Công việc cần dừng thì Điều phối viên tạm dừng từng Công việc.', requireReason: true };
      case 'PROJECT_RESUME': return { title: `Tiếp tục dự án ${project.code}?`, message: 'Dự án chuyển về Đang thực hiện và có thể lập, giao Công việc mới.', requireReason: false };
      case 'PROJECT_CLOSE': return { title: `Kết thúc dự án ${project.code}?`, message: 'Chỉ kết thúc được khi mọi Công việc ở Hoàn tất hoặc Đã hủy và mọi vướng mắc Đã đóng. Dự án Đã kết thúc chỉ còn để xem và tra cứu.', requireReason: true };
      case 'PROJECT_REOPEN': return { title: `Mở lại dự án ${project.code}?`, message: 'Dự án về Đang thực hiện. Cần có ít nhất một QC hiệu lực.', requireReason: true };
      default: return { title: '', message: '', requireReason: false };
    }
  }

  function openBlocker(blocker: Blocker) {
    if (!blocker.screen) return;
    const screen = SCREENS.find((item) => item.code === blocker.screen);
    if (!screen) return;
    const route = screen.route.replace('[projectId]', String(projectId)).replace('[taskId]', String(blocker.refId ?? ''));
    setRefusal(null);
    router.push(route as never);
  }

  if (!Number.isInteger(projectId) || projectId < 1) {
    return <View style={styles.page}><Text accessibilityRole="alert" style={styles.error}>Mã dự án không hợp lệ.</Text></View>;
  }
  if (projectQuery.isLoading) return <View style={styles.page}><Text style={styles.muted}>Đang tải thông tin dự án…</Text></View>;
  if (projectQuery.error || !project) {
    return <View style={styles.page}><Text accessibilityRole="alert" style={styles.error}>{projectQuery.error instanceof Error ? projectQuery.error.message : 'Không tải được thông tin dự án.'}</Text></View>;
  }

  const visibleActions = data.allowedProjectActions;
  const confirmation = confirmAction ? actionDetails(confirmAction) : null;

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={[styles.heading, isPhone && styles.headingPhone]}>
        <View style={styles.titleGroup}>
          <Text style={styles.title}>{SCREEN.name}</Text>
          <Text style={styles.subtitle}>{project.code} · {project.name}</Text>
        </View>
        <StatusChip label={PROJECT_STATUS_LABEL[project.status]} colorName={statusColor(project.status)} />
      </View>

      <View style={[styles.actions, isPhone && styles.actionsPhone]}>
        {visibleActions.includes('PROJECT_UPDATE') ? <Button size="compact" kind="secondary" label="Sửa thông tin" onPress={openEdit} /> : null}
        {visibleActions.filter((action) => action !== 'PROJECT_UPDATE').map((action) => (
          <Button key={action} size="compact" kind={action === 'PROJECT_CLOSE' ? 'secondary' : 'primary'} label={COMMANDS[action].title} disabled={pending} onPress={() => setConfirmAction(action)} />
        ))}
      </View>
      {message ? <Text accessibilityLiveRegion="polite" style={styles.success}>{message}</Text> : null}

      {project.status === 'PREPARING' ? <Text style={styles.notice}>Công việc chỉ lập được khi dự án Đang thực hiện. Kích hoạt khi đã thiết lập xong và dự án có ít nhất một QC.</Text> : null}
      {project.status === 'SUSPENDED' ? <Text style={styles.notice}>Dự án Tạm dừng: không lập, không giao Công việc mới; Công việc đã có giữ nguyên trạng thái.</Text> : null}
      {project.status === 'CLOSED' ? <Text style={styles.notice}>Dự án Đã kết thúc chỉ còn để xem và tra cứu.</Text> : null}

      <View style={styles.tabs}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabList}>
          {projectTabs.map((tab) => {
            const route = tab.route.replace('[projectId]', String(projectId));
            return (
              <Pressable key={tab.code} accessibilityRole="link" onPress={() => router.push(route as never)} style={[styles.tab, pathname === route && styles.tabActive]}>
                <Text style={[styles.tabText, pathname === route && styles.tabTextActive]}>{tab.name}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Thông tin dự án</Text>
        <View style={[styles.details, isPhone && styles.detailsPhone]}>
          <InfoItem label="Mã" value={project.code} />
          <InfoItem label="Tên dự án" value={project.name} />
          <InfoItem label="Địa điểm" value={project.location} />
          <InfoItem label="Chủ đầu tư" value={project.investor} />
          <InfoItem label="Thời gian dự kiến" value={formatRange(project.plannedStartDate, project.plannedEndDate)} />
          <InfoItem label="Quản lý dự án" value={project.managerName} />
          <InfoItem label="Mô tả" value={project.description} wide />
        </View>
      </View>

      <Modal transparent visible={showEdit} animationType="fade" onRequestClose={() => setShowEdit(false)}>
        <View style={styles.overlay}>
          <View style={[styles.dialog, isPhone && styles.dialogPhone]}>
            <Text style={styles.dialogTitle}>Sửa thông tin dự án {project.code}</Text>
            <ScrollView style={styles.formScroll} contentContainerStyle={styles.formFields} keyboardShouldPersistTaps="handled">
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Mã dự án</Text>
                <View style={styles.readonly}><Text style={styles.readonlyText}>{project.code}</Text></View>
              </View>
              <Controller control={form.control} name="name" render={({ field, fieldState }) => <Field label="Tên dự án" required value={field.value} onChangeText={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} />} />
              <Controller control={form.control} name="location" render={({ field, fieldState }) => <Field label="Địa điểm" value={field.value} onChangeText={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} />} />
              <Controller control={form.control} name="investor" render={({ field, fieldState }) => <Field label="Chủ đầu tư" value={field.value} onChangeText={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} />} />
              <View style={[styles.dateRow, isPhone && styles.dateRowPhone]}>
                <Controller control={form.control} name="plannedStartDate" render={({ field, fieldState }) => <DateField label="Ngày bắt đầu dự kiến" placeholder="dd/mm/yyyy" value={field.value} onChangeText={field.onChange} error={fieldState.error?.message} />} />
                <Controller control={form.control} name="plannedEndDate" render={({ field, fieldState }) => <DateField label="Ngày kết thúc dự kiến" placeholder="dd/mm/yyyy" value={field.value} onChangeText={field.onChange} error={fieldState.error?.message} />} />
              </View>
              <Controller control={form.control} name="description" render={({ field, fieldState }) => <Field label="Mô tả" value={field.value} onChangeText={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} multiline numberOfLines={4} style={styles.multiline} />} />
              <Text style={styles.note}>Mã, tên dự án do Quản trị viên nhập khi tạo. Ngày kết thúc phải sau ngày bắt đầu. Mỗi lần sửa được ghi vào lịch sử thay đổi.</Text>
              {editError ? <Text accessibilityRole="alert" style={styles.error}>{editError}</Text> : null}
            </ScrollView>
            <View style={styles.dialogActions}>
              <Button size="compact" kind="secondary" label="Quay lại" onPress={() => setShowEdit(false)} />
              <Button size="compact" label={updateProject.isPending ? 'Đang lưu…' : 'Lưu'} disabled={updateProject.isPending} onPress={form.handleSubmit(saveProject)} />
            </View>
          </View>
        </View>
      </Modal>

      {confirmation ? (
        <ConfirmDialog
          visible={Boolean(confirmAction)}
          title={confirmation.title}
          message={confirmation.message}
          requireReason={confirmation.requireReason}
          onCancel={() => setConfirmAction(null)}
          onConfirm={(reason) => confirmAction && runProjectAction(confirmAction, reason)}
        />
      ) : null}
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

function InfoItem({ label, value, wide = false }: { label: string; value: string | null; wide?: boolean }) {
  return (
    <View style={[styles.infoItem, wide && styles.infoItemWide]}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>{value?.trim() || MESSAGES.EMPTY}</Text>
    </View>
  );
}

function fromIsoDate(value: string | null): string {
  if (!value) return '';
  const [year, month, day] = value.slice(0, 10).split('-');
  return `${day}/${month}/${year}`;
}

function toIsoDate(value: string): string | null {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${match[3]}-${match[2]}-${match[1]}`;
}

function formatRange(start: string | null, end: string | null): string {
  return start && end ? `${fromIsoDate(start)} – ${fromIsoDate(end)}` : MESSAGES.EMPTY;
}

function statusColor(status: ProjectData['project']['status']): 'yellow' | 'blue' | 'orange' | 'gray' {
  if (status === 'PREPARING') return 'yellow';
  if (status === 'ACTIVE') return 'blue';
  if (status === 'SUSPENDED') return 'orange';
  return 'gray';
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, gap: 16, padding: 24, backgroundColor: color.bg },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  headingPhone: { alignItems: 'flex-start', flexDirection: 'column' },
  titleGroup: { flex: 1, gap: 2 },
  title: { color: color.text, fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '600' },
  subtitle: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  actions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  actionsPhone: { alignItems: 'flex-start' },
  success: { color: '#166534', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  notice: { padding: 12, borderWidth: 1, borderColor: '#FDE68A', borderRadius: 8, backgroundColor: '#FFFBEB', color: '#92400E', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  tabs: { borderBottomWidth: 1, borderColor: color.border },
  tabList: { flexDirection: 'row', gap: 4 },
  tab: { paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabActive: { borderBottomColor: color.primary },
  tabText: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  tabTextActive: { color: color.primary, fontWeight: '600' },
  card: { gap: 20, padding: 20, borderWidth: 1, borderColor: color.border, borderRadius: 10, backgroundColor: color.bg },
  sectionTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  details: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 20, columnGap: 24 },
  detailsPhone: { flexDirection: 'column', gap: 16 },
  infoItem: { flexBasis: '30%', minWidth: 180, flexGrow: 1, gap: 4 },
  infoItemWide: { flexBasis: '100%' },
  infoLabel: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 18 },
  infoValue: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  muted: { color: color.textMuted, fontFamily: font.family, fontSize: 14 },
  error: { color: '#991B1B', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, backgroundColor: color.overlay },
  dialog: { width: '100%', maxWidth: 640, maxHeight: '90%', gap: 16, padding: 24, borderRadius: 12, backgroundColor: color.bg, shadowColor: '#000000', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.18, shadowRadius: 24, elevation: 8 },
  dialogPhone: { maxHeight: '95%', padding: 18 },
  dialogTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  formScroll: { flexGrow: 0 },
  formFields: { gap: 14, paddingBottom: 4 },
  fieldGroup: { gap: 6 },
  fieldLabel: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  readonly: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 12, borderWidth: 1, borderColor: color.border, borderRadius: 8, backgroundColor: '#F3F4F6' },
  readonlyText: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  dateRow: { flexDirection: 'row', gap: 12 },
  dateRowPhone: { flexDirection: 'column' },
  multiline: { minHeight: 96, paddingTop: 10, textAlignVertical: 'top' },
  note: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 19 },
  dialogActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
});
