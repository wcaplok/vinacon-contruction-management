// MH-W08 Thành viên dự án và khu vực phụ trách
import { Fragment, useMemo, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import {
  MESSAGES,
  PROJECT_ROLES,
  ROLE_LABEL,
  SCREENS,
  type Blocker,
  type ProjectRole,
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
import { ConfirmDialog } from '../../../../src/ui/ConfirmDialog';
import { DataTable, type DataColumn } from '../../../../src/ui/DataTable';
import { ProjectSetupTabs } from '../../../../src/ui/ProjectSetupTabs';
import { RefusalDialog } from '../../../../src/ui/RefusalDialog';
import { SelectField } from '../../../../src/ui/SelectField';
import { StatusChip } from '../../../../src/ui/StatusChip';
import { color, font } from '../../../../src/ui/theme';

const projectMemberSchema = z.object({
  memberId: z.number(),
  accountId: z.number(),
  fullName: z.string(),
  phone: z.string().nullable().optional(),
  jobTitle: z.string().nullable().optional(),
  accountStatus: z.string().optional(),
  role: z.enum(['PROJECT_MANAGER', 'COORDINATOR', 'QC']),
  isActive: z.boolean().optional(),
  validFrom: z.string(),
  validTo: z.string().nullable(),
  areaIds: z.array(z.number()),
  areas: z
    .array(
      z.object({
        id: z.number(),
        code: z.string(),
        name: z.string(),
        sectionCode: z.string().optional(),
        sectionName: z.string().optional(),
      }),
    )
    .optional(),
});

type ProjectMemberRow = z.infer<typeof projectMemberSchema>;

const accountOptionSchema = z.object({
  id: z.number(),
  fullName: z.string(),
  jobTitle: z.string().nullable(),
});

type AccountOption = z.infer<typeof accountOptionSchema>;

interface StructureData {
  sections: Array<{
    id: number;
    code: string;
    name: string;
    isActive: boolean;
    areas: Array<{
      id: number;
      code: string;
      name: string;
      locationDesc: string | null;
      isActive: boolean;
      coordinatorNames: string[];
    }>;
  }>;
}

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

export default function ProjectMembersScreen() {
  const params = useLocalSearchParams<{ projectId: string }>();
  const projectId = Number(params.projectId);
  const { width } = useWindowDimensions();
  const useMemberCards = width < 900;
  const isPhone = width < 640;

  const session = useSession();
  const currentProject = session.me?.projects.find((p) => p.id === projectId);
  const isClosed = currentProject?.status === 'CLOSED';
  const isManager = currentProject?.roles.includes('PROJECT_MANAGER');
  const canEdit = isManager && !isClosed;

  const [showEnded, setShowEnded] = useState(false);
  const [showAddDialog, setShowAddDialog] = useState(false);
  const [editingAreasMember, setEditingAreasMember] = useState<ProjectMemberRow | null>(null);
  const [endingMember, setEndingMember] = useState<ProjectMemberRow | null>(null);
  const [refusal, setRefusal] = useState<RefusalState | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  // Form states for Add Member
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [selectedRole, setSelectedRole] = useState<ProjectRole>('COORDINATOR');
  const [selectedAreaIds, setSelectedAreaIds] = useState<number[]>([]);
  const [addError, setAddError] = useState<string | null>(null);

  // Form states for Edit Areas
  const [editAreaIds, setEditAreaIds] = useState<number[]>([]);
  const [editAreasError, setEditAreasError] = useState<string | null>(null);

  const projectQuery = useQ('PROJECT', { projectId }, { enabled: Number.isInteger(projectId) && projectId > 0 });
  const membersQuery = useQ(
    'PROJECT_MEMBERS',
    { projectId, includeEnded: showEnded },
    { enabled: Number.isInteger(projectId) && projectId > 0 },
  );
  const structureQuery = useQ(
    'PROJECT_STRUCTURE',
    { projectId },
    { enabled: Number.isInteger(projectId) && projectId > 0 },
  );
  const accountOptionsQuery = useQ('ACCOUNT_OPTIONS', { projectId }, { enabled: canEdit });

  const addMemberCmd = useCmd('MEMBER_ADD', { invalidate: ['PROJECT_MEMBERS', 'PROJECT_STRUCTURE', 'PROJECT', 'ME'] });
  const setAreasCmd = useCmd('MEMBER_SET_AREAS', { invalidate: ['PROJECT_MEMBERS', 'PROJECT_STRUCTURE', 'PROJECT', 'ME'] });
  const endMemberCmd = useCmd('MEMBER_END', { invalidate: ['PROJECT_MEMBERS', 'PROJECT_STRUCTURE', 'PROJECT', 'ME'] });

  const membersResult = useMemo(
    () => z.array(projectMemberSchema).safeParse(membersQuery.data),
    [membersQuery.data],
  );
  const members = membersResult.success ? membersResult.data : [];

  const accountsResult = useMemo(
    () => z.array(accountOptionSchema).safeParse(accountOptionsQuery.data),
    [accountOptionsQuery.data],
  );
  const accounts: AccountOption[] = accountsResult.success ? accountsResult.data : [];

  const structure: StructureData | null = structureQuery.data ? (structureQuery.data as StructureData) : null;

  // Options for Account SelectField
  const accountSelectOptions = useMemo(
    () =>
      accounts.map((acc) => ({
        value: String(acc.id),
        label: `${acc.fullName}${acc.jobTitle ? ` · ${acc.jobTitle}` : ''}`,
      })),
    [accounts],
  );

  // Options for Role SelectField
  const roleSelectOptions = useMemo(
    () =>
      PROJECT_ROLES.map((r) => ({
        value: r,
        label: ROLE_LABEL[r],
      })),
    [],
  );

  function openAddModal() {
    setSelectedAccountId(accounts[0] ? String(accounts[0].id) : '');
    setSelectedRole('COORDINATOR');
    setSelectedAreaIds([]);
    setAddError(null);
    setMessage(null);
    setShowAddDialog(true);
  }

  function openEditAreasModal(member: ProjectMemberRow) {
    setEditingAreasMember(member);
    setEditAreaIds([...member.areaIds]);
    setEditAreasError(null);
    setMessage(null);
  }

  async function handleAddMember() {
    if (!selectedAccountId) {
      setAddError('Vui lòng chọn tài khoản.');
      return;
    }
    setAddError(null);
    try {
      await addMemberCmd.mutateAsync({
        projectId,
        accountId: Number(selectedAccountId),
        role: selectedRole,
        areaIds: selectedRole === 'COORDINATOR' ? selectedAreaIds : [],
      });
      setShowAddDialog(false);
      setMessage('Đã thêm thành viên vào dự án.');
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.body.error.code === 'CONFLICT') {
          const acc = accounts.find((a) => String(a.id) === selectedAccountId);
          const name = acc?.fullName ?? 'Người này';
          setAddError(`${name} đang là ${ROLE_LABEL[selectedRole]} của dự án.`);
          return;
        }
        setAddError(err.message);
      } else {
        setAddError(err instanceof Error ? err.message : 'Không thể thêm thành viên.');
      }
    }
  }

  async function handleSaveAreas() {
    if (!editingAreasMember) return;
    setEditAreasError(null);
    try {
      await setAreasCmd.mutateAsync({
        memberId: editingAreasMember.memberId,
        areaIds: editAreaIds,
      });
      setEditingAreasMember(null);
      setMessage(`Đã cập nhật khu vực phụ trách cho ${editingAreasMember.fullName}.`);
    } catch (err) {
      if (err instanceof ApiClientError && err.body.error.blockers?.length) {
        const mem = editingAreasMember;
        setEditingAreasMember(null);
        setRefusal({
          title: `Chưa cập nhật được khu vực phụ trách của ${mem.fullName}`,
          message: err.message,
          blockers: err.body.error.blockers,
        });
      } else {
        setEditAreasError(err instanceof Error ? err.message : 'Không thể cập nhật khu vực.');
      }
    }
  }

  async function handleConfirmEndMember() {
    if (!endingMember) return;
    const mem = endingMember;
    try {
      await endMemberCmd.mutateAsync({ memberId: mem.memberId });
      setEndingMember(null);
      setMessage(`Đã kết thúc vai trò ${ROLE_LABEL[mem.role]} của ${mem.fullName}.`);
    } catch (err) {
      setEndingMember(null);
      if (err instanceof ApiClientError && err.body.error.blockers?.length) {
        setRefusal({
          title: `Chưa kết thúc được vai trò của ${mem.fullName}`,
          message: err.message,
          blockers: err.body.error.blockers,
        });
      } else {
        setMessage(err instanceof Error ? err.message : 'Không thể kết thúc vai trò.');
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

  function toggleAreaSelection(areaId: number, isEditing: boolean) {
    if (isEditing) {
      setEditAreaIds((prev) =>
        prev.includes(areaId) ? prev.filter((id) => id !== areaId) : [...prev, areaId],
      );
    } else {
      setSelectedAreaIds((prev) =>
        prev.includes(areaId) ? prev.filter((id) => id !== areaId) : [...prev, areaId],
      );
    }
  }

  const columns: DataColumn<ProjectMemberRow>[] = [
    {
      key: 'fullName',
      label: 'Họ tên',
      width: 190,
      render: (m) => <Text numberOfLines={1} style={styles.cellText}>{m.fullName}</Text>,
    },
    {
      key: 'phone',
      label: 'Điện thoại',
      width: 140,
      render: (m) => <Text numberOfLines={1} style={styles.cellText}>{m.phone ?? '—'}</Text>,
    },
    {
      key: 'role',
      label: 'Vai trò',
      width: 150,
      render: (m) => <Text numberOfLines={1} style={styles.cellText}>{ROLE_LABEL[m.role]}</Text>,
    },
    {
      key: 'areas',
      label: 'Khu vực phụ trách',
      width: 330,
      render: (m) => {
        if (m.role !== 'COORDINATOR') {
          return <Text numberOfLines={1} style={styles.cellText}>—</Text>;
        }
        if (!m.areaIds.length) {
          return <Text numberOfLines={1} style={styles.cellText}>{MESSAGES.EMPTY}</Text>;
        }
        const areaCodes = m.areas?.map((a) => a.code).join(', ') ?? m.areaIds.join(', ');
        return <Text numberOfLines={1} style={styles.cellText}>{areaCodes}</Text>;
      },
    },
    ...(showEnded ? [{
      key: 'validity',
      label: 'Thời gian hiệu lực',
      width: 250,
      render: (m: ProjectMemberRow) => <Text numberOfLines={1} style={styles.cellText}>{formatDate(m.validFrom)} – {m.validTo ? formatDate(m.validTo) : 'Hiện tại'}</Text>,
    }] : []),
    {
      key: 'actions',
      label: 'Thao tác',
      width: 300,
      render: (m) => {
        const isEnded = m.validTo !== null && new Date(m.validTo) <= new Date();
        if (!canEdit || isEnded) return null;

        return (
          <View style={styles.actionButtons}>
            {m.role === 'COORDINATOR' ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => openEditAreasModal(m)}
                style={styles.actionLink}
              >
                <Text style={styles.linkText}>Sửa khu vực</Text>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              onPress={() => setEndingMember(m)}
              style={styles.actionLink}
            >
                <Text style={styles.linkText}>Kết thúc vai trò</Text>
            </Pressable>
          </View>
        );
      },
    },
  ];
  const tableWidth = columns.reduce((total, column) => total + (column.width ?? 120), 0);

  if (!Number.isInteger(projectId) || projectId < 1) {
    return (
      <View style={styles.page}>
        <Text accessibilityRole="alert" style={styles.error}>
          Mã dự án không hợp lệ.
        </Text>
      </View>
    );
  }

  if (membersQuery.isLoading || projectQuery.isLoading) {
    return (
      <View style={styles.page}>
        <Text style={styles.muted}>Đang tải danh sách thành viên dự án…</Text>
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.page}>
      {/* Header */}
      <View style={[styles.heading, isPhone && styles.headingPhone]}>
          <Text style={styles.title}>Thành viên dự án</Text>
          <View style={styles.headingActions}>
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: showEnded }}
              onPress={() => setShowEnded(!showEnded)}
              style={styles.historyToggle}
            >
              <View style={[styles.checkboxBox, showEnded && styles.checkboxBoxChecked]}>
                {showEnded ? <Text style={styles.checkboxCheckMark}>✓</Text> : null}
              </View>
              <Text style={styles.historyToggleText}>Hiện vai trò đã kết thúc</Text>
            </Pressable>
            {canEdit ? <Button size="compact" kind="primary" label="Thêm thành viên" onPress={openAddModal} /> : null}
          </View>
      </View>

      {message ? (
        <Text accessibilityLiveRegion="polite" style={styles.success}>
          {message}
        </Text>
      ) : null}

        <ProjectSetupTabs projectId={projectId} activeCode="MH-W08" />

      {/* Table or Cards */}
      {useMemberCards ? (
        <View style={styles.cardList}>
          {members.length ? (
            members.map((m) => {
              const isEnded = m.validTo !== null && new Date(m.validTo) <= new Date();
              const areaCodes =
                m.role !== 'COORDINATOR'
                  ? '—'
                  : m.areaIds.length
                    ? m.areas?.map((a) => a.code).join(', ') ?? m.areaIds.join(', ')
                    : 'Chưa có';

              return (
                <View key={m.memberId} style={styles.memberCard}>
                  <View style={styles.cardHead}>
                    <View style={styles.cardIdentity}>
                      <Text style={styles.cardName}>{m.fullName}</Text>
                      <Text style={styles.cardSubtitle}>
                        {m.phone ?? MESSAGES.EMPTY} · {m.jobTitle ?? 'Chưa có chức danh'}
                      </Text>
                    </View>
                    {isEnded ? (
                      <StatusChip label="Đã kết thúc" colorName="gray" textStyle={styles.statusChipText} />
                    ) : m.accountStatus === 'LOCKED' ? (
                      <StatusChip label="Tài khoản bị khóa" colorName="orange" textStyle={styles.statusChipText} />
                    ) : (
                      <StatusChip label="Đang hiệu lực" colorName="blue" textStyle={styles.statusChipText} />
                    )}
                  </View>

                  <View style={styles.cardDetails}>
                    <View style={styles.cardField}>
                      <Text style={styles.cardLabel}>Vai trò</Text>
                      <Text style={styles.cellText}>{ROLE_LABEL[m.role]}</Text>
                    </View>
                    <View style={styles.cardField}>
                      <Text style={styles.cardLabel}>Khu vực phụ trách</Text>
                      <Text style={styles.cellText}>{areaCodes}</Text>
                    </View>
                    <View style={styles.cardField}>
                      <Text style={styles.cardLabel}>Hiệu lực</Text>
                      <Text style={styles.cellText}>
                        {formatDate(m.validFrom)} – {m.validTo ? formatDate(m.validTo) : 'Hiện tại'}
                      </Text>
                    </View>
                  </View>

                  {canEdit && !isEnded ? (
                    <View style={[styles.actionButtons, styles.cardActions]}>
                      {m.role === 'COORDINATOR' ? (
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => openEditAreasModal(m)}
                          style={styles.actionLink}
                        >
                          <Text style={styles.linkText}>Sửa khu vực</Text>
                        </Pressable>
                      ) : null}
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setEndingMember(m)}
                        style={styles.actionLink}
                      >
                        <Text style={styles.linkDangerText}>Kết thúc vai trò</Text>
                      </Pressable>
                    </View>
                  ) : null}
                </View>
              );
            })
          ) : (
            <View style={styles.cardEmpty}>
              <Text style={styles.emptyText}>Chưa có thành viên nào trong dự án.</Text>
            </View>
          )}
        </View>
      ) : (
          <DataTable
            columns={columns}
            rows={members}
            tableWidth={tableWidth}
            emptyLabel="Chưa có thành viên nào trong dự án."
            getRowKey={(row) => row.memberId}
          />
      )}

      {/* Note footer */}
      <Text style={styles.footerNote}>
        Kết thúc vai trò ghi đến ngày, không xóa. Dự án phải còn ít nhất một Quản lý dự án và, khi Đang thực hiện, ít nhất một QC hiệu lực.
      </Text>

      {/* Modal 1: Thêm thành viên */}
      <Modal transparent visible={showAddDialog} animationType="fade" onRequestClose={() => setShowAddDialog(false)}>
        <View style={styles.overlay}>
          <View style={[styles.dialog, isPhone && styles.dialogPhone]}>
            <Text style={styles.dialogTitle}>Thêm thành viên dự án</Text>

            <ScrollView style={styles.formScroll} contentContainerStyle={styles.formFields} keyboardShouldPersistTaps="handled">
              {addError ? (
                <Text accessibilityRole="alert" style={styles.error}>
                  {addError}
                </Text>
              ) : null}

              <SelectField
                label="Tài khoản *"
                value={selectedAccountId}
                options={accountSelectOptions}
                onChange={setSelectedAccountId}
                placeholder="Chọn tài khoản"
              />

              <SelectField
                label="Vai trò *"
                value={selectedRole}
                options={roleSelectOptions}
                onChange={(val) => setSelectedRole(val as ProjectRole)}
              />

              {selectedRole === 'COORDINATOR' ? (
                <View style={styles.areaSelectionSection}>
                  <Text style={styles.fieldLabel}>Khu vực phụ trách (Điều phối viên) *</Text>
                  {structure?.sections?.length ? (
                    structure.sections
                      .filter((sec) => sec.isActive)
                      .map((sec) => (
                        <View key={sec.id} style={styles.sectionGroup}>
                          <Text style={styles.sectionHeading}>
                            {sec.code} – {sec.name}
                          </Text>
                          <View style={styles.areaCheckboxGrid}>
                            {sec.areas
                              .filter((a) => a.isActive)
                              .map((a) => {
                                const checked = selectedAreaIds.includes(a.id);
                                return (
                                  <Pressable
                                    key={a.id}
                                    accessibilityRole="checkbox"
                                    accessibilityState={{ checked }}
                                    onPress={() => toggleAreaSelection(a.id, false)}
                                    style={styles.areaCheckboxItem}
                                  >
                                    <View style={[styles.checkboxBox, checked && styles.checkboxBoxChecked]}>
                                      {checked ? <Text style={styles.checkboxCheckMark}>✓</Text> : null}
                                    </View>
                                    <Text style={styles.areaLabel}>
                                      {a.code} ({a.name})
                                    </Text>
                                  </Pressable>
                                );
                              })}
                          </View>
                        </View>
                      ))
                  ) : (
                    <Text style={styles.muted}>Dự án chưa có khu vực nào.</Text>
                  )}
                </View>
              ) : null}

              <View style={styles.readonlyField}>
                <Text style={styles.fieldLabel}>Từ ngày *</Text>
                <View style={styles.readonlyBox}>
                  <Text style={styles.readonlyText}>{formatDate(new Date().toISOString())}</Text>
                </View>
              </View>

              <Text style={styles.dialogNote}>
                Chỉ liệt kê tài khoản đang Hoạt động; một người được giữ nhiều vai trò. Khu vực phụ trách chọn theo hạng mục, chỉ Điều phối viên cần.
              </Text>
            </ScrollView>

            <View style={styles.dialogActions}>
              <Button kind="secondary" label="Quay lại" onPress={() => setShowAddDialog(false)} />
              <Button kind="primary" label="Lưu" disabled={addMemberCmd.isPending} onPress={handleAddMember} />
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal 2: Sửa khu vực phụ trách */}
      <Modal
        transparent
        visible={Boolean(editingAreasMember)}
        animationType="fade"
        onRequestClose={() => setEditingAreasMember(null)}
      >
        <View style={styles.overlay}>
          <View style={[styles.dialog, isPhone && styles.dialogPhone]}>
            <Text style={styles.dialogTitle}>
              Sửa khu vực phụ trách – {editingAreasMember?.fullName}
            </Text>

            <ScrollView style={styles.formScroll} contentContainerStyle={styles.formFields} keyboardShouldPersistTaps="handled">
              {editAreasError ? (
                <Text accessibilityRole="alert" style={styles.error}>
                  {editAreasError}
                </Text>
              ) : null}

              <View style={styles.areaSelectionSection}>
                {structure?.sections?.length ? (
                  structure.sections
                    .filter((sec) => sec.isActive)
                    .map((sec) => (
                      <View key={sec.id} style={styles.sectionGroup}>
                        <Text style={styles.sectionHeading}>
                          {sec.code} – {sec.name}
                        </Text>
                        <View style={styles.areaCheckboxGrid}>
                          {sec.areas
                            .filter((a) => a.isActive)
                            .map((a) => {
                              const checked = editAreaIds.includes(a.id);
                              return (
                                <Pressable
                                  key={a.id}
                                  accessibilityRole="checkbox"
                                  accessibilityState={{ checked }}
                                  onPress={() => toggleAreaSelection(a.id, true)}
                                  style={styles.areaCheckboxItem}
                                >
                                  <View style={[styles.checkboxBox, checked && styles.checkboxBoxChecked]}>
                                    {checked ? <Text style={styles.checkboxCheckMark}>✓</Text> : null}
                                  </View>
                                  <Text style={styles.areaLabel}>
                                    {a.code} ({a.name})
                                  </Text>
                                </Pressable>
                              );
                            })}
                        </View>
                      </View>
                    ))
                ) : (
                  <Text style={styles.muted}>Dự án chưa có khu vực nào.</Text>
                )}
              </View>

              <Text style={styles.dialogNote}>
                Mỗi khu vực có thể có nhiều Điều phối viên; mỗi lần sửa khu vực được ghi vào lịch sử thay đổi.
              </Text>
            </ScrollView>

            <View style={styles.dialogActions}>
              <Button kind="secondary" label="Quay lại" onPress={() => setEditingAreasMember(null)} />
              <Button kind="primary" label="Lưu" disabled={setAreasCmd.isPending} onPress={handleSaveAreas} />
            </View>
          </View>
        </View>
      </Modal>

      {/* Confirm Dialog: Kết thúc vai trò */}
      <ConfirmDialog
        visible={Boolean(endingMember)}
        title={
          endingMember
            ? `Kết thúc vai trò ${ROLE_LABEL[endingMember.role]} của ${endingMember.fullName}?`
            : ''
        }
        message="Kết thúc vai trò ghi đến ngày hiện tại, giữ nguyên lịch sử trong dự án."
        onCancel={() => setEndingMember(null)}
        onConfirm={handleConfirmEndMember}
      />

      {/* Refusal Dialog: Khi kết thúc vai trò hoặc sửa khu vực bị BLOCKED */}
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
    backgroundColor: color.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxBoxChecked: { backgroundColor: color.primary, borderColor: color.primary },
  checkboxCheckMark: { color: '#FFFFFF', fontSize: 12, fontWeight: '700', lineHeight: 14 },
  filterLabel: { color: color.text, fontFamily: font.family, fontSize: 14, fontWeight: '500' },
  filterNote: { color: color.textMuted, fontFamily: font.family, fontSize: 13, fontStyle: 'italic' },

  tableFrame: {
    width: '100%',
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: color.bg,
  },
  nameCell: { gap: 2 },
  cellBold: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 18, fontWeight: '600' },
  cellText: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  cellMuted: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 16 },
  statusChipText: { fontSize: 12 },

  cardList: { width: '100%', gap: 12 },
  memberCard: {
    width: '100%',
    gap: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: 10,
    backgroundColor: color.bg,
  },
  cardHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  cardIdentity: { flex: 1, minWidth: 0, gap: 4 },
  cardName: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 22, fontWeight: '600' },
  cardSubtitle: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  cardDetails: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  cardField: { flexGrow: 1, flexBasis: 160, minWidth: 0, gap: 4 },
  cardLabel: { color: color.textMuted, fontFamily: font.family, fontSize: 12, lineHeight: 16 },
  cardActions: { flexWrap: 'wrap', rowGap: 8, paddingTop: 12, borderTopWidth: 1, borderColor: '#E5E7EB' },
  cardEmpty: { minHeight: 96, justifyContent: 'center', borderWidth: 1, borderColor: color.border, borderRadius: 10, backgroundColor: color.bg },
  emptyText: { paddingHorizontal: 16, color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },

  actionButtons: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  actionLink: { paddingVertical: 4 },
    linkText: { color: color.primary, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '400' },
  linkDangerText: { color: '#DC2626', fontFamily: font.family, fontSize: 13, fontWeight: '600' },

  footerNote: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 18 },

  overlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    backgroundColor: color.overlay,
  },
  dialog: {
    width: '100%',
    maxWidth: 580,
    maxHeight: '88%',
    borderRadius: 12,
    backgroundColor: color.bg,
    padding: 24,
    gap: 16,
  },
  dialogPhone: { maxWidth: '100%' },
  dialogTitle: { color: color.text, fontFamily: font.family, fontSize: 18, fontWeight: '700' },
  formScroll: { flexGrow: 0 },
  formFields: { gap: 16 },
  fieldLabel: { color: color.text, fontFamily: font.family, fontSize: 14, fontWeight: '600' },

  areaSelectionSection: { gap: 12, marginTop: 4 },
  sectionGroup: { gap: 6, paddingLeft: 4 },
  sectionHeading: { color: color.text, fontFamily: font.family, fontSize: 13, fontWeight: '700' },
  areaCheckboxGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingLeft: 8 },
  areaCheckboxItem: { maxWidth: '100%', minWidth: 0, flexGrow: 1, flexBasis: 220, flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  areaLabel: { flex: 1, minWidth: 0, color: color.text, fontFamily: font.family, fontSize: 13 },

  readonlyField: { gap: 6 },
  readonlyBox: {
    height: 40,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: 8,
    backgroundColor: '#F9FAFB',
  },
  readonlyText: { color: color.textMuted, fontFamily: font.family, fontSize: 14 },

  dialogNote: { color: color.textMuted, fontFamily: font.family, fontSize: 12, lineHeight: 16, fontStyle: 'italic' },
  dialogActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 12, marginTop: 8 },
});
