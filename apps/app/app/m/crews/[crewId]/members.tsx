// MH-M12 Thành viên Tổ
import { useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { CREW_MEMBER_ROLES, CREW_MEMBER_ROLE_LABEL, COMMANDS, SCREENS } from '@vinacon/shared';
import { z } from 'zod';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ApiClientError } from '../../../../src/api/client';
import { useCmd, useQ } from '../../../../src/api/hooks';
import { fmtDate } from '../../../../src/format';
import { Button } from '../../../../src/ui/Button';
import { Field } from '../../../../src/ui/Field';
import { StatusChip } from '../../../../src/ui/StatusChip';
import { color, font } from '../../../../src/ui/theme';

const SCREEN = SCREENS.find((screen) => screen.code === 'MH-M12');
const membersSchema = z.array(z.object({
  id: z.number(), fullName: z.string(), role: z.enum(CREW_MEMBER_ROLES), note: z.string().nullable(),
  validFrom: z.string(), validTo: z.string().nullable(), crewCode: z.string(), crewName: z.string(),
}));
const addMemberLabel = COMMANDS.CREW_MEMBER_ADD.title.replace(/ Tổ$/, '');

export default function CrewMembersScreen() {
  const { crewId: rawCrewId } = useLocalSearchParams<{ crewId: string }>();
  const crewId = Number(rawCrewId);
  const validCrewId = Number.isSafeInteger(crewId) && crewId > 0;
  const [showAdd, setShowAdd] = useState(false);
  const [fullName, setFullName] = useState('');
  const [note, setNote] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const membersQuery = useQ('CREW_MEMBERS', { crewId }, { enabled: validCrewId });
  const members = membersQuery.data ? membersSchema.parse(membersQuery.data) : [];
  const addMember = useCmd('CREW_MEMBER_ADD', { invalidate: ['CREW_MEMBERS'] });
  const leaveMember = useCmd('CREW_MEMBER_LEAVE', { invalidate: ['CREW_MEMBERS'] });
  const returnMember = useCmd('CREW_MEMBER_RETURN', { invalidate: ['CREW_MEMBERS'] });
  const isBusy = addMember.isPending || leaveMember.isPending || returnMember.isPending;
  const currentMembers = members.filter((member) => member.validTo === null);
  const pastMembers = members.filter((member) => member.role === CREW_MEMBER_ROLES[1] && member.validTo !== null);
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

  async function applyAction(memberId: number, action: 'leave' | 'return') {
    setMessage(null);
    try {
      if (action === 'leave') await leaveMember.mutateAsync({ crewMemberId: memberId });
      else await returnMember.mutateAsync({ crewMemberId: memberId });
      setMessage(action === 'leave' ? 'Đã ghi nhận thành viên nghỉ.' : 'Đã ghi nhận thành viên quay lại.');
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
        <View style={styles.list}>
            {currentMembers.map((member) => member.role === CREW_MEMBER_ROLES[0]
            ? <View key={member.id} style={styles.card}>
              <Text style={styles.name}>{member.fullName}</Text>
              <StatusChip label={CREW_MEMBER_ROLE_LABEL.LEADER} colorName="blue" />
            </View>
            : <View key={member.id} style={styles.card}>
              <View style={styles.memberInfo}>
                <Text style={styles.name}>{member.fullName}</Text>
                <Text style={styles.detail}>{member.note ? `${member.note} · ` : ''}Từ {fmtDate(member.validFrom)}</Text>
              </View>
              <Button kind="secondary" label={COMMANDS.CREW_MEMBER_LEAVE.title} disabled={isBusy} onPress={() => void applyAction(member.id, 'leave')} />
            </View>)}
          {currentMembers.length === 0 ? <Text style={styles.empty}>Chưa có thành viên đang làm.</Text> : null}
        </View>

        <View style={styles.pastSection}>
          <Text style={styles.sectionTitle}>Đã nghỉ</Text>
          {pastMembers.length === 0 ? <Text style={styles.empty}>Chưa có</Text> : pastMembers.map((member) => (
            <View key={member.id} style={styles.card}>
              <View style={styles.memberInfo}>
                <Text style={styles.name}>{member.fullName}</Text>
                <Text style={styles.detail}>Từ {fmtDate(member.validFrom)} đến {member.validTo ? fmtDate(member.validTo) : '—'}{member.note ? ` · ${member.note}` : ''}</Text>
              </View>
                <Button kind="secondary" label={COMMANDS.CREW_MEMBER_RETURN.title} disabled={isBusy} onPress={() => void applyAction(member.id, 'return')} />
            </View>
          ))}
            <Text style={styles.note}>Khi quay lại, hệ thống cập nhật chính dòng thành viên đã nghỉ. Công nhân không có tài khoản.</Text>
        </View>
      </ScrollView>

      <View style={styles.bottomBar}>
        <Button label={addMemberLabel} onPress={() => { setFullName(''); setNote(''); setFormError(null); setShowAdd(true); }} />
      </View>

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
  memberInfo: { flex: 1, gap: 4 },
  name: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  detail: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  sectionTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '700' },
  pastSection: { gap: 10, padding: 16, borderRadius: 12, backgroundColor: color.bg },
  empty: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  note: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  bottomBar: { paddingVertical: 12, paddingHorizontal: 16, borderTopWidth: 1, borderColor: color.border, backgroundColor: color.bg },
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20, backgroundColor: color.overlay },
  dialog: { width: '100%', maxWidth: 520, gap: 16, padding: 20, borderRadius: 12, backgroundColor: color.bg },
  dialogTitle: { color: color.text, fontFamily: font.family, fontSize: 18, lineHeight: 26, fontWeight: '700' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8 },
  success: { color: '#166534', fontSize: 14 },
  error: { color: '#991B1B', fontSize: 14, lineHeight: 21 },
  stateMessage: { padding: 16, color: color.text },
});
