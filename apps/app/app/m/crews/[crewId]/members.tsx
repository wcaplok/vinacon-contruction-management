// MH-M12 Thành viên Tổ
import { useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { CREW_MEMBER_ROLES, CREW_MEMBER_ROLE_LABEL, COMMANDS, SCREENS, type ListView } from '@vinacon/shared';
import { z } from 'zod';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ApiClientError } from '../../../../src/api/client';
import { useCmd, useQ } from '../../../../src/api/hooks';
import { useRetainedListView } from '../../../../src/api/use-retained-list-view';
import { useSession } from '../../../../src/session';
import { fmtDate } from '../../../../src/format';
import { Button } from '../../../../src/ui/Button';
import { Field } from '../../../../src/ui/Field';
import { StatusChip } from '../../../../src/ui/StatusChip';
import { RetainedListTabs } from '../../../../src/ui/RetainedListTabs';
import { color, font } from '../../../../src/ui/theme';

const SCREEN = SCREENS.find((screen) => screen.code === 'MH-M12');
const membersSchema = z.array(z.object({
  id: z.number(), fullName: z.string(), role: z.enum(CREW_MEMBER_ROLES), note: z.string().nullable(),
  validFrom: z.string(), validTo: z.string().nullable(), crewCode: z.string(), crewName: z.string(),
}));
const addMemberLabel = COMMANDS.CREW_MEMBER_ADD.title.replace(/ Tổ$/, '');
const memberViewLabels: Record<ListView, string> = { OPEN: 'Đang hoạt động', PROCESSED: 'Đã nghỉ', ALL: 'Tất cả' };

export default function CrewMembersScreen() {
  const { crewId: rawCrewId } = useLocalSearchParams<{ crewId: string }>();
  const crewId = Number(rawCrewId);
  const validCrewId = Number.isSafeInteger(crewId) && crewId > 0;
  const { me } = useSession();
  const [view, setView] = useRetainedListView(`vinacon:list-view:crew-members:${crewId}:${me?.accountId ?? 0}`);
  const [showAdd, setShowAdd] = useState(false);
  const [fullName, setFullName] = useState('');
  const [note, setNote] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const membersQuery = useQ('CREW_MEMBERS', { crewId }, { enabled: validCrewId });
  const members = membersQuery.data ? membersSchema.parse(membersQuery.data) : [];
  const addMember = useCmd('CREW_MEMBER_ADD', { invalidate: ['CREW_MEMBERS'] });
  const leaveMember = useCmd('CREW_MEMBER_LEAVE', { invalidate: ['CREW_MEMBERS'] });
  const isBusy = addMember.isPending || leaveMember.isPending;
  const currentMembers = members.filter((member) => member.validTo === null);
  const pastMembers = members.filter((member) => member.role === CREW_MEMBER_ROLES[1] && member.validTo !== null);
  const viewCounts = { open: currentMembers.length, processed: pastMembers.length, total: currentMembers.length + pastMembers.length };
  const visibleMembers = view === 'OPEN' ? currentMembers : view === 'PROCESSED' ? pastMembers : [...currentMembers, ...pastMembers];
  const crew = members[0];

  async function saveMember() {
    setFormError(null);
    if (!crew) return;
    try {
      const input = { crewId, fullName: fullName.trim(), ...(note.trim() ? { note: note.trim() } : {}) };
      await addMember.mutateAsync(input);
      setShowAdd(false);
      setFullName('');
      setNote('');
      setMessage('Đã thêm thành viên.');
    } catch (error) {
      const apiError = error instanceof ApiClientError ? error.body.error : null;
      setFormError(apiError?.fields?.fullName ?? (error instanceof Error ? error.message : 'Không thể thêm thành viên.'));
    }
  }

  async function applyAction(memberId: number) {
    setMessage(null);
    try {
      await leaveMember.mutateAsync({ crewMemberId: memberId });
      setMessage('Đã ghi nhận thành viên nghỉ.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Không thể cập nhật thành viên.');
    }
  }

  if (!SCREEN || !validCrewId) return <Text style={styles.stateMessage}>Không tìm thấy Tổ.</Text>;
  if (membersQuery.isLoading) return <Text style={styles.stateMessage}>Đang tải thành viên Tổ…</Text>;
  if (membersQuery.error || !crew) return <Text accessibilityRole="alert" style={styles.error}>{membersQuery.error instanceof Error ? membersQuery.error.message : 'Không tải được thành viên Tổ.'}</Text>;

  return (
    <View style={styles.page}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>{crew.crewName} · {currentMembers.length} người</Text>
        {message ? <Text accessibilityLiveRegion="polite" style={styles.success}>{message}</Text> : null}
        <RetainedListTabs value={view} counts={viewCounts} labels={memberViewLabels} onChange={setView} />
        <View style={styles.list}>
            {visibleMembers.map((member) => member.validTo === null
            ? <View key={member.id} style={[styles.card, member.validTo !== null && styles.processedRow]}>
              <View style={styles.memberInfo}>
                <Text style={styles.name}>{member.fullName}</Text>
                {member.role === CREW_MEMBER_ROLES[0] ? <StatusChip label={CREW_MEMBER_ROLE_LABEL.LEADER} colorName="blue" /> : <Text style={styles.detail}>{member.note ? `${member.note} · ` : ''}Từ {fmtDate(member.validFrom)}</Text>}
              </View>
              {member.role === CREW_MEMBER_ROLES[1] ? <Button kind="secondary" label={COMMANDS.CREW_MEMBER_LEAVE.title} disabled={isBusy} onPress={() => void applyAction(member.id)} /> : null}
            </View>
            : <View key={member.id} style={[styles.card, styles.processedRow]}>
              <View style={styles.memberInfo}>
                <Text style={styles.name}>{member.fullName}</Text>
                <Text style={styles.detail}>Từ {fmtDate(member.validFrom)} đến {member.validTo ? fmtDate(member.validTo) : '—'}{member.note ? ` · ${member.note}` : ''}</Text>
              </View>
              <Text style={styles.detail}>Đã nghỉ</Text>
            </View>)}
          {visibleMembers.length === 0 ? <Text style={styles.empty}>{view === 'PROCESSED' ? 'Chưa có thành viên đã nghỉ.' : 'Chưa có thành viên đang làm.'}</Text> : null}
          {pastMembers.length > 0 ? <Text style={styles.note}>Thành viên đã nghỉ vẫn được giữ trong lịch sử của Tổ. Công nhân không có tài khoản.</Text> : null}
        </View>
      </ScrollView>

      {view !== 'PROCESSED' ? <View style={styles.bottomBar}>
        <Button label={addMemberLabel} onPress={() => { setFullName(''); setNote(''); setFormError(null); setShowAdd(true); }} />
      </View> : null}

      <Modal transparent visible={showAdd} animationType="fade" onRequestClose={() => setShowAdd(false)}>
        <View style={styles.overlay}>
          <View style={styles.dialog}>
              <Text style={styles.dialogTitle}>{addMemberLabel}</Text>
            <Field label="Họ tên" required placeholder="Nhập họ tên" value={fullName} onChangeText={setFullName} />
            <Field label="Ghi chú" placeholder="Ví dụ: quê quán, để phân biệt người trùng tên" value={note} onChangeText={setNote} />
            {formError ? <Text accessibilityRole="alert" style={styles.error}>{formError}</Text> : null}
            <Text style={styles.note}>Ngày vào Tổ tự ghi là hôm nay.</Text>
            <View style={styles.actions}>
              <Button kind="secondary" label="Quay lại" onPress={() => setShowAdd(false)} />
              <Button label={isBusy ? 'Đang lưu…' : 'Lưu'} disabled={isBusy || !fullName.trim()} onPress={() => void saveMember()} />
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#F3F4F6' },
  content: { gap: 12, padding: 16, paddingBottom: 32 },
  title: { color: color.text, fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '700' },
  list: { gap: 12 },
  card: { minHeight: 60, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: 16, borderRadius: 12, backgroundColor: color.bg },
  processedRow: { opacity: 0.55 },
  memberInfo: { flex: 1, gap: 4 },
  name: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  detail: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  sectionTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '700' },
  pastSection: { gap: 10, padding: 16, borderRadius: 12, backgroundColor: color.bg },
  empty: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  note: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  bottomBar: { paddingVertical: 12, paddingHorizontal: 16, borderTopWidth: 1, borderColor: color.border, backgroundColor: color.bg },
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20, backgroundColor: color.overlay },
  dialog: { width: '100%', maxWidth: 520, gap: 16, padding: 20, borderRadius: 12, backgroundColor: color.bg },
  dialogTitle: { color: color.text, fontFamily: font.family, fontSize: 18, lineHeight: 26, fontWeight: '700' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8 },
  success: { color: '#166534', fontSize: 16 },
  error: { color: '#991B1B', fontSize: 16, lineHeight: 24 },
  stateMessage: { padding: 16, color: color.text },
});
