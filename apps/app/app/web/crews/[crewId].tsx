// MH-W03 Hồ sơ Tổ
import { useMemo, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import {
  CREW_MEMBER_ROLES,
  CREW_MEMBER_ROLE_LABEL,
  CREW_STATUSES,
  CREW_STATUS_LABEL,
  COMMANDS,
  PROJECT_STATUSES,
  PROJECT_STATUS_LABEL,
  SCREENS,
  TASK_STATUSES,
  type ListView,
} from '@vinacon/shared';
import { z } from 'zod';
import { Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { ApiClientError } from '../../../src/api/client';
import { useCmd, useQ } from '../../../src/api/hooks';
import { useRetainedListView } from '../../../src/api/use-retained-list-view';
import { useSession } from '../../../src/session';
import { fmtDate } from '../../../src/format';
import { Button } from '../../../src/ui/Button';
import { DataTable, type DataColumn } from '../../../src/ui/DataTable';
import { DateField } from '../../../src/ui/DateField';
import { Field } from '../../../src/ui/Field';
import { SelectField } from '../../../src/ui/SelectField';
import { StatusChip } from '../../../src/ui/StatusChip';
import { TaskStatusChip } from '../../../src/ui/TaskStatusChip';
import { RetainedListTabs } from '../../../src/ui/RetainedListTabs';
import { color, font } from '../../../src/ui/theme';

const SCREEN = SCREENS.find((screen) => screen.code === 'MH-W03');
const profileSchema = z.object({
  crew: z.object({
    id: z.number(),
    code: z.string(),
    name: z.string(),
    tradeId: z.number(),
    tradeName: z.string(),
    status: z.enum(CREW_STATUSES),
    note: z.string().nullable(),
    leader: z
      .object({
        id: z.number(),
        accountId: z.number(),
        fullName: z.string(),
        phone: z.string().nullable(),
      })
      .nullable(),
  }),
  leaderHistory: z.array(
    z.object({
      id: z.number(),
      accountId: z.number(),
      fullName: z.string(),
      phone: z.string().nullable(),
      validFrom: z.string(),
      validTo: z.string().nullable(),
      note: z.string().nullable(),
    }),
  ),
  members: z.array(
    z.object({
      id: z.number(),
      fullName: z.string(),
      role: z.enum(CREW_MEMBER_ROLES),
      accountId: z.number().nullable(),
      note: z.string().nullable(),
      validFrom: z.string(),
      validTo: z.string().nullable(),
    }),
  ),
  projects: z.array(
    z.object({
      projectCrewId: z.number(),
      projectId: z.number(),
      code: z.string(),
      name: z.string(),
      status: z.enum(PROJECT_STATUSES),
      joinedOn: z.string(),
      leftOn: z.string().nullable(),
      leaveReason: z.string().nullable(),
    }),
  ),
  stats: z.object({
    completedTasks: z.number(),
    firstPassRate: z.number().nullable(),
    firstPassPassed: z.number(),
    firstPassTotal: z.number(),
    reworkCount: z.number(),
    inspectionTotal: z.number(),
    inspectionPassed: z.number(),
    inspectionFailed: z.number(),
  }),
  tasks: z.array(
    z.object({
      id: z.number(),
      projectId: z.number(),
      projectCode: z.string(),
      code: z.string(),
      name: z.string(),
      status: z.enum(TASK_STATUSES),
    }),
  ),
});
const accountOptionsSchema = z.array(
  z.object({ id: z.number(), fullName: z.string(), jobTitle: z.string().nullable() }),
);
const memberActionLabel = {
  add: COMMANDS.CREW_MEMBER_ADD.title.replace(/ Tổ$/, ''),
  edit: COMMANDS.CREW_MEMBER_EDIT.title.replace(/ dòng thành viên nhập sai$/, ''),
  editDialog: COMMANDS.CREW_MEMBER_EDIT.title.replace(/ nhập sai$/, ''),
  leave: COMMANDS.CREW_MEMBER_LEAVE.title,
};
const memberViewLabels: Record<ListView, string> = { OPEN: 'Đang hoạt động', PROCESSED: 'Đã nghỉ', ALL: 'Tất cả' };
type Profile = z.infer<typeof profileSchema>;
type CrewMember = Profile['members'][number];
type CrewTask = Profile['tasks'][number];

export default function CrewProfileScreen() {
  const { crewId: rawCrewId } = useLocalSearchParams<{ crewId: string }>();
  const crewId = Number(rawCrewId);
  const validCrewId = Number.isSafeInteger(crewId) && crewId > 0;
  const { me } = useSession();
  const isAdmin = Boolean(me?.isAdmin);

  const { width } = useWindowDimensions();
  const horizontalOffset = width < 900 ? 32 : 288;
  const [frameWidth, setFrameWidth] = useState(0);
  const tableWidth = frameWidth > 0 ? frameWidth : Math.max(700, width - horizontalOffset - 34);

  const [atDate, setAtDate] = useState('');
  const [memberView, setMemberView] = useRetainedListView(`vinacon:list-view:crew-profile-members:${crewId}:${me?.accountId ?? 0}`);
  const [dialog, setDialog] = useState<'add' | 'edit' | 'changeLeader' | null>(null);
  const [selectedMember, setSelectedMember] = useState<CrewMember | null>(null);
  const [fullName, setFullName] = useState('');
  const [note, setNote] = useState('');
  const [validFrom, setValidFrom] = useState('');
  const [validTo, setValidTo] = useState('');
  const [newLeaderAccountId, setNewLeaderAccountId] = useState('');
  const [leaderChangeReason, setLeaderChangeReason] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [dateError, setDateError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const profileQuery = useQ('CREW_PROFILE', { crewId, atDate: atDate || undefined }, { enabled: validCrewId });
  const profile = useMemo(
    () => (profileQuery.data ? profileSchema.parse(profileQuery.data) : null),
    [profileQuery.data],
  );
  const accountOptionsQuery = useQ('ACCOUNT_OPTIONS', {}, { enabled: isAdmin && dialog === 'changeLeader' });
  const accountOptions = useMemo(
    () => (accountOptionsQuery.data ? accountOptionsSchema.parse(accountOptionsQuery.data) : []),
    [accountOptionsQuery.data],
  );
  const leaderOptions = useMemo(
    () =>
      accountOptions
        .filter((account) => account.id !== profile?.crew.leader?.accountId)
        .map((account) => ({
          value: String(account.id),
          label: account.jobTitle ? `${account.fullName} · ${account.jobTitle}` : account.fullName,
        })),
    [accountOptions, profile?.crew.leader?.accountId],
  );
  const addMember = useCmd('CREW_MEMBER_ADD', { invalidate: ['CREW_PROFILE', 'CREW_MEMBERS'] });
  const editMember = useCmd('CREW_MEMBER_EDIT', { invalidate: ['CREW_PROFILE', 'CREW_MEMBERS'] });
  const leaveMember = useCmd('CREW_MEMBER_LEAVE', { invalidate: ['CREW_PROFILE', 'CREW_MEMBERS'] });
  const changeLeader = useCmd('CREW_CHANGE_LEADER', { invalidate: ['CREW_PROFILE', 'CREWS', 'CREW_MEMBERS'] });
  const isBusy =
    addMember.isPending ||
    editMember.isPending ||
    leaveMember.isPending ||
    changeLeader.isPending;
  const members = profile?.members ?? [];
  const canManageCrew = isAdmin && profile?.crew.status === CREW_STATUSES[0];
  const activeMembers = atDate ? members : members.filter((member) => member.validTo === null);
  const pastMembers = atDate ? [] : members.filter((member) => member.validTo !== null);
  const memberViewCounts = { open: activeMembers.length, processed: pastMembers.length, total: activeMembers.length + pastMembers.length };
  const visibleMembers = memberView === 'OPEN' ? activeMembers : memberView === 'PROCESSED' ? pastMembers : [...activeMembers, ...pastMembers];

  function openAdd() {
    setFullName('');
    setNote('');
    setFormError(null);
    setDateError(null);
    setDialog('add');
  }

  function openChangeLeader() {
    setNewLeaderAccountId('');
    setLeaderChangeReason('');
    setFormError(null);
    setMessage(null);
    setDialog('changeLeader');
  }

  function openEdit(member: CrewMember) {
    setSelectedMember(member);
    setFullName(member.fullName);
    setNote(member.note ?? '');
    setValidFrom(member.validFrom);
    setValidTo(member.validTo ?? '');
    setFormError(null);
    setDateError(null);
    setDialog('edit');
  }

  function closeDialog() {
    setDialog(null);
    setSelectedMember(null);
    setFormError(null);
    setDateError(null);
    setNewLeaderAccountId('');
    setLeaderChangeReason('');
  }

  async function saveMember() {
    setFormError(null);
    setDateError(null);
    if (!profile) return;
    if (!fullName.trim()) {
      setFormError('Nhập họ tên thành viên.');
      return;
    }
    if (dialog === 'edit' && validTo && validTo < validFrom) {
      setDateError('Đến ngày không được trước từ ngày');
      return;
    }
    try {
      if (dialog === 'add') {
        const values = { crewId: profile.crew.id, fullName, ...(note.trim() ? { note: note.trim() } : {}) };
        const parsed = COMMANDS.CREW_MEMBER_ADD.input.parse(values);
        await addMember.mutateAsync(parsed);
        setMessage('Đã thêm thành viên.');
      } else if (dialog === 'edit' && selectedMember) {
        const parsed = COMMANDS.CREW_MEMBER_EDIT.input.parse({
          crewMemberId: selectedMember.id,
          fullName: fullName.trim(),
          note: note.trim() || null,
          validFrom,
          validTo: validTo || null,
        });
        await editMember.mutateAsync(parsed);
        setMessage('Đã cập nhật dòng thành viên.');
      }
      closeDialog();
    } catch (error) {
      const apiError = error instanceof ApiClientError ? error.body.error : null;
      const dateMessage = apiError?.fields?.validTo;
      if (dateMessage) setDateError(dateMessage);
      else setFormError(error instanceof Error ? error.message : 'Không thể lưu thành viên.');
    }
  }

  async function saveLeaderChange() {
    setFormError(null);
    if (!profile) return;
    if (!newLeaderAccountId) {
      setFormError('Bắt buộc chọn Tổ trưởng mới');
      return;
    }
    if (!leaderChangeReason.trim()) {
      setFormError('Bắt buộc nhập lý do');
      return;
    }
    try {
      const parsed = COMMANDS.CREW_CHANGE_LEADER.input.parse({
        crewId: profile.crew.id,
        newLeaderAccountId: Number(newLeaderAccountId),
        reason: leaderChangeReason.trim(),
      });
      await changeLeader.mutateAsync(parsed);
      closeDialog();
      setMessage('Đã đổi Tổ trưởng.');
    } catch (error) {
      const apiError = error instanceof ApiClientError ? error.body.error : null;
      setFormError(apiError?.fields?.reason ?? (error instanceof Error ? error.message : 'Không thể đổi Tổ trưởng.'));
    }
  }

  async function applyMemberAction(member: CrewMember) {
    setMessage(null);
    setFormError(null);
    try {
      await leaveMember.mutateAsync({ crewMemberId: member.id });
      setMessage('Đã ghi nhận thành viên nghỉ.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Không thể cập nhật thành viên.');
    }
  }

  const memberBaseTotal = isAdmin ? 1000 : 840;
  const scaleMemberCol = (w: number) => Math.max(w, Math.floor((w * tableWidth) / memberBaseTotal));
  const scaleProjectCol = (w: number) => Math.max(w, Math.floor((w * tableWidth) / 700));
  const scaleTaskCol = (w: number) => Math.max(w, Math.floor((w * tableWidth) / 610));

  const columns = useMemo<DataColumn<CrewMember>[]>(
    () => [
      {
        key: 'name',
        label: 'Họ tên',
        width: scaleMemberCol(220),
        render: (member) => (
          <Text numberOfLines={1} style={styles.cell}>
            {member.fullName}
          </Text>
        ),
      },
      {
        key: 'role',
        label: 'Vai trò',
        width: scaleMemberCol(140),
        render: (member) => <Text style={styles.cell}>{CREW_MEMBER_ROLE_LABEL[member.role]}</Text>,
      },
      {
        key: 'from',
        label: 'Từ ngày',
        width: scaleMemberCol(130),
        render: (member) => <Text style={styles.cell}>{fmtDate(member.validFrom)}</Text>,
      },
      {
        key: 'to',
        label: 'Đến ngày',
        width: scaleMemberCol(130),
        render: (member) => <Text style={styles.cell}>{member.validTo ? fmtDate(member.validTo) : '—'}</Text>,
      },
      {
        key: 'note',
        label: 'Ghi chú',
        width: scaleMemberCol(220),
        render: (member) => (
          <Text numberOfLines={1} style={styles.cell}>
            {member.note || '—'}
          </Text>
        ),
      },
      ...(isAdmin
        ? [
            {
              key: 'actions',
              label: 'Thao tác',
              width: scaleMemberCol(160),
              render: (member: CrewMember) =>
                !canManageCrew || member.role !== CREW_MEMBER_ROLES[1] || member.validTo !== null ? (
                  <Text style={styles.cell}>—</Text>
                ) : (
                  <View style={styles.rowActions}>
                    <Pressable accessibilityRole="button" onPress={() => openEdit(member)}>
                      <Text style={styles.actionText}>Sửa</Text>
                    </Pressable>
                    {member.validTo === null ? (
                      <Pressable
                        accessibilityRole="button"
                        disabled={isBusy}
                        onPress={() => void applyMemberAction(member)}
                      >
                        <Text style={styles.actionText}>{memberActionLabel.leave}</Text>
                      </Pressable>
                    ) : null}
                  </View>
                ),
            },
          ]
        : []),
    ],
    [canManageCrew, isAdmin, isBusy, tableWidth],
  );

  const projectColumns = useMemo<DataColumn<Profile['projects'][number]>[]>(
    () => [
      {
        key: 'project',
        label: 'Dự án',
        width: scaleProjectCol(320),
        render: (project) => (
          <Text numberOfLines={1} style={styles.cell}>
            {project.code} · {project.name}
          </Text>
        ),
      },
      {
        key: 'joined',
        label: 'Tham gia từ',
        width: scaleProjectCol(160),
        render: (project) => <Text style={styles.cell}>{fmtDate(project.joinedOn)}</Text>,
      },
      {
        key: 'status',
        label: 'Trạng thái dự án',
        width: scaleProjectCol(220),
        render: (project) => (
          <StatusChip label={PROJECT_STATUS_LABEL[project.status].replace(/^Dự án:\s*/, '')} colorName="blue" />
        ),
      },
    ],
    [tableWidth],
  );

  const taskColumns = useMemo<DataColumn<CrewTask>[]>(
    () => [
      {
        key: 'code',
        label: 'Mã',
        width: scaleTaskCol(100),
        render: (task) => <Text style={styles.cell}>{task.code}</Text>,
      },
      {
        key: 'name',
        label: 'Tên Công việc',
        width: scaleTaskCol(260),
        render: (task) => (
          <Text numberOfLines={1} style={styles.cell}>
            {task.name}
          </Text>
        ),
      },
      {
        key: 'status',
        label: 'Trạng thái',
        width: scaleTaskCol(250),
        render: (task) => <TaskStatusChip status={task.status} />,
      },
    ],
    [tableWidth],
  );

  if (!SCREEN || !validCrewId) return <Text style={styles.stateMessage}>Không tìm thấy hồ sơ Tổ.</Text>;
  if (profileQuery.isLoading) return <Text style={styles.stateMessage}>Đang tải hồ sơ Tổ…</Text>;
  if (profileQuery.error || !profile) {
    return (
      <Text accessibilityRole="alert" style={styles.error}>
        {profileQuery.error instanceof Error ? profileQuery.error.message : 'Không tải được hồ sơ Tổ.'}
      </Text>
    );
  }

  const { crew, stats } = profile;
  const rate =
    stats.firstPassRate === null
      ? 'Chưa có'
      : `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 }).format(stats.firstPassRate)}% (${stats.firstPassPassed}/${stats.firstPassTotal})`;

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={styles.heading}>
        <View style={styles.titleLine}>
          <Text style={styles.title}>
            {crew.code} {crew.name}
          </Text>
          <StatusChip
            label={CREW_STATUS_LABEL[crew.status]}
            colorName={crew.status === CREW_STATUSES[0] ? 'green' : 'gray'}
            style={styles.statusChip}
            textStyle={styles.statusText}
          />
          {canManageCrew ? (
            <Button
              size="compact"
              kind="secondary"
              label={COMMANDS.CREW_CHANGE_LEADER.title}
              disabled={isBusy}
              onPress={openChangeLeader}
            />
          ) : null}
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Thông tin</Text>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Nghề</Text>
          <Text style={styles.infoValue}>{crew.tradeName}</Text>
        </View>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Tổ trưởng</Text>
          <Text style={styles.infoValue}>
            {crew.leader
              ? `${crew.leader.fullName}${crew.leader.phone ? ` · ${crew.leader.phone}` : ''}`
              : 'Chưa có'}
          </Text>
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Thành viên</Text>
        <View style={styles.dateFilter}>
          <DateField
            label="Thành phần tại ngày"
            value={atDate}
            onChangeText={setAtDate}
            size="compact"
            style={styles.dateFilterField}
          />
          {atDate ? <Button size="compact" kind="secondary" label="Xóa lọc ngày" onPress={() => setAtDate('')} /> : null}
        </View>
        <RetainedListTabs
          value={memberView}
          counts={memberViewCounts}
          labels={memberViewLabels}
          onChange={setMemberView}
        />
        {message ? (
          <Text accessibilityLiveRegion="polite" style={styles.success}>
            {message}
          </Text>
        ) : null}
        <View style={styles.tableWrap} onLayout={(e) => setFrameWidth(e.nativeEvent.layout.width)}>
          <DataTable
            columns={columns}
            rows={visibleMembers}
            tableWidth={tableWidth}
            getRowKey={(member) => member.id}
            getRowOpacity={(member) => (!atDate && member.validTo !== null) || crew.status !== CREW_STATUSES[0] ? 0.55 : 1}
            emptyLabel={memberView === 'OPEN' ? (atDate ? 'Chưa có thành viên tại ngày này.' : 'Chưa có thành viên đang hoạt động.') : memberView === 'PROCESSED' ? 'Chưa có thành viên đã nghỉ.' : 'Chưa có thành viên.'}
          />
        </View>
        {canManageCrew ? (
          <View style={styles.addMemberWrap}>
            <Button size="compact" kind="secondary" label={memberActionLabel.add} onPress={openAdd} />
          </View>
        ) : null}
        <Text style={styles.note}>
          Công nhân không có tài khoản. Mỗi đợt làm trong Tổ là một dòng; dòng Tổ trưởng không có thao tác.
        </Text>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Dự án tham gia</Text>
        <View style={styles.tableWrap} onLayout={(e) => setFrameWidth(e.nativeEvent.layout.width)}>
          <DataTable
            columns={projectColumns}
            rows={profile.projects}
            tableWidth={tableWidth}
            getRowKey={(project) => project.projectCrewId}
            emptyLabel="Chưa tham gia dự án."
          />
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Số liệu chất lượng</Text>
        <Text style={styles.body}>
          Công việc đã Hoàn tất: {stats.completedTasks} · Tỷ lệ Đạt ở lần kiểm đầu: {rate} · Số lần làm lại:{' '}
          {stats.reworkCount} · Lần kiểm: {stats.inspectionTotal} (Đạt {stats.inspectionPassed}, Không đạt{' '}
          {stats.inspectionFailed})
        </Text>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Công việc của Tổ</Text>
        <View style={styles.tableWrap} onLayout={(e) => setFrameWidth(e.nativeEvent.layout.width)}>
          <DataTable
            columns={taskColumns}
            rows={profile.tasks}
            tableWidth={tableWidth}
            getRowKey={(task) => `${task.projectId}-${task.id}`}
            emptyLabel="Chưa có Công việc trong dự án bạn được phân công."
          />
        </View>
        <Text style={styles.note}>
          Chi tiết Công việc chỉ hiện trong dự án bạn được phân công; dự án khác chỉ hiện số tổng hợp.
        </Text>
      </View>

      <Modal transparent visible={dialog !== null} animationType="fade" onRequestClose={closeDialog}>
        <View style={styles.overlay}>
          <View style={[styles.dialog, dialog === 'changeLeader' && styles.changeLeaderDialog]}>
            <Text style={styles.dialogTitle}>
              {dialog === 'add'
                ? `${memberActionLabel.add} – ${crew.name}`
                : dialog === 'changeLeader'
                  ? `${COMMANDS.CREW_CHANGE_LEADER.title} ${crew.code} ${crew.name}`
                  : memberActionLabel.editDialog}
            </Text>
            <ScrollView
              contentContainerStyle={[styles.formFields, dialog === 'changeLeader' && styles.changeLeaderFields]}
              keyboardShouldPersistTaps="handled"
            >
              {dialog === 'changeLeader' ? (
                <>
                  <Field
                    label="Tổ trưởng hiện tại"
                    value={
                      crew.leader
                        ? `${crew.leader.fullName}${crew.leader.phone ? ` · ${crew.leader.phone}` : ''}`
                        : 'Chưa có'
                    }
                    editable={false}
                    style={styles.readonlyField}
                  />
                  <SelectField
                    label="Tổ trưởng mới"
                    required
                    value={newLeaderAccountId}
                    options={leaderOptions}
                    placeholder="Chọn tài khoản đang Hoạt động"
                    onChange={(value) => {
                      setNewLeaderAccountId(value);
                      setFormError(null);
                    }}
                    error={!newLeaderAccountId ? formError ?? undefined : undefined}
                    style={styles.compactSelect}
                  />
                  {accountOptionsQuery.isLoading ? (
                    <Text style={styles.note}>Đang tải danh sách tài khoản…</Text>
                  ) : null}
                  {accountOptionsQuery.error ? (
                    <Text accessibilityRole="alert" style={styles.error}>
                      {accountOptionsQuery.error instanceof Error
                        ? accountOptionsQuery.error.message
                        : 'Không tải được danh sách tài khoản.'}
                    </Text>
                  ) : null}
                  {!accountOptionsQuery.isLoading && !accountOptionsQuery.error && leaderOptions.length === 0 ? (
                    <Text style={styles.note}>Chưa có tài khoản đang Hoạt động để chọn.</Text>
                  ) : null}
                  <Pressable
                    accessibilityRole="link"
                    onPress={() => {
                      closeDialog();
                      router.push('/web/accounts' as never);
                    }}
                  >
                    <Text style={styles.accountLink}>Chưa có tài khoản? Tạo tài khoản ›</Text>
                  </Pressable>
                  <Field
                    label="Lý do"
                    required
                    placeholder="Nhập lý do"
                    value={leaderChangeReason}
                    onChangeText={(value) => {
                      setLeaderChangeReason(value);
                      setFormError(null);
                    }}
                    multiline
                    error={newLeaderAccountId ? formError ?? undefined : undefined}
                    style={styles.reasonField}
                  />
                  <Text style={styles.note}>
                    Tổ trưởng mới thao tác mọi Công việc của Tổ ở các dự án Tổ đang tham gia; Tổ trưởng cũ mất quyền trên
                    các Công việc đó. Điều phối viên có Công việc mở của Tổ được báo.
                  </Text>
                </>
              ) : (
                <>
                  <Field
                    label="Họ tên"
                    required
                    placeholder="Nhập họ tên"
                    value={fullName}
                    onChangeText={(value) => {
                      setFullName(value);
                      setFormError(null);
                    }}
                    error={formError === 'Nhập họ tên thành viên.' ? formError : undefined}
                  />
                  <Field
                    label="Ghi chú"
                    placeholder="Nhập ghi chú"
                    value={note}
                    onChangeText={setNote}
                    multiline
                  />
                  {dialog === 'edit' ? (
                    <>
                      <DateField label="Từ ngày" value={validFrom} onChangeText={(value) => { setValidFrom(value); setDateError(null); }} size="compact" />
                      <DateField
                        label="Đến ngày"
                        value={validTo}
                        onChangeText={(value) => {
                          setValidTo(value);
                          setDateError(null);
                        }}
                        size="compact"
                        error={dateError ?? undefined}
                      />
                      <Text style={styles.note}>
                        Đến ngày không được trước Từ ngày. Mỗi lần sửa được ghi vào lịch sử thay đổi (giá trị cũ → mới).
                      </Text>
                    </>
                  ) : (
                    <Text style={styles.note}>Từ ngày tự ghi là hôm nay. Thành viên không có tài khoản.</Text>
                  )}
                  {formError && formError !== 'Nhập họ tên thành viên.' ? (
                    <Text accessibilityRole="alert" style={styles.error}>{formError}</Text>
                  ) : null}
                </>
              )}
            </ScrollView>
            <View style={styles.dialogActions}>
              <Button size="compact" kind="secondary" label="Quay lại" onPress={closeDialog} />
              <Button
                size="compact"
                label={isBusy ? 'Đang lưu…' : dialog === 'changeLeader' ? 'Xác nhận' : 'Lưu'}
                disabled={
                  isBusy ||
                  (dialog === 'changeLeader'
                    ? !newLeaderAccountId || !leaderChangeReason.trim() || accountOptionsQuery.isLoading
                    : false)
                }
                onPress={() => void (dialog === 'changeLeader' ? saveLeaderChange() : saveMember())}
              />
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { gap: 16, paddingBottom: 24, backgroundColor: color.bg },
  heading: { gap: 0 },
  titleLine: { minHeight: 36, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 12 },
  title: { flex: 1, color: '#1A1A1A', fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '600' },
  statusChip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
  statusText: { fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '500' },
  section: {
    gap: 8,
    padding: 16,
    borderWidth: 1,
    borderColor: '#D4D4D4',
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
  },
  sectionTitle: { color: '#1A1A1A', fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  infoRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  infoLabel: { width: 150, color: '#5C5C5C', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  infoValue: { flex: 1, minWidth: 0, color: '#1A1A1A', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  body: { color: '#1A1A1A', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  dateFilter: { flexDirection: 'row', alignItems: 'flex-end', flexWrap: 'wrap', gap: 10 },
  dateFilterField: { width: 220 },
  tableWrap: { width: '100%' },
  addMemberWrap: { alignItems: 'flex-start' },
  rowActions: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  actionText: { color: '#1D4ED8', fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  cell: { color: '#1A1A1A', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  note: { color: '#5C5C5C', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  success: { color: '#166534', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  error: { color: '#991B1B', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  stateMessage: { padding: 20, color: color.text },
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: color.overlay },
  dialog: {
    width: '100%',
    maxWidth: 560,
    maxHeight: '90%',
    gap: 16,
    padding: 24,
    borderRadius: 12,
    backgroundColor: color.bg,
  },
  changeLeaderDialog: { maxWidth: 400, gap: 12 },
  dialogTitle: { color: '#1A1A1A', fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  formFields: { gap: 16, paddingBottom: 4 },
  changeLeaderFields: { gap: 12 },
  readonlyField: { minHeight: 36, paddingVertical: 8, backgroundColor: '#E5E7EB', color: '#8A8A8A' },
  compactSelect: { minHeight: 36 },
  reasonField: { minHeight: 72, paddingVertical: 8, textAlignVertical: 'top' },
  accountLink: { color: color.primary, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  dialogActions: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8 },
});
