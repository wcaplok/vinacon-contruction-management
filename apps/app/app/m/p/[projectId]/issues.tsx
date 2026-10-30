// MH-M10 Danh sách Vướng mắc
import { useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { ISSUE_CATEGORY_LABEL, ISSUE_LEVEL_LABEL, ISSUE_STATUS_LABEL, SCREENS, issueSchema, type IssueDto } from '@vinacon/shared';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { z } from 'zod';
import { useQ } from '../../../../src/api/hooks';
import { useSession } from '../../../../src/session';
import { fmtDateTime } from '../../../../src/format';
import { Button } from '../../../../src/ui/Button';
import { color, font } from '../../../../src/ui/theme';

const SCREEN = SCREENS.find((screen) => screen.code === 'MH-M10')!;
const issuePageSchema = z.object({ items: z.array(issueSchema), total: z.number() });
type IssueTab = 'REPORTED' | 'HANDLING' | 'ALL';

export default function MobileIssuesScreen() {
  const { projectId: rawProjectId } = useLocalSearchParams<{ projectId: string }>();
  const projectId = Number(rawProjectId);
  const validProjectId = Number.isSafeInteger(projectId) && projectId > 0;
  const { me } = useSession();
  const project = me?.projects.find((item) => item.id === projectId);
  const allowedRole = project?.roles.some((role) => ['CREW_LEADER', 'QC', 'COORDINATOR', 'PROJECT_MANAGER'].includes(role)) ?? false;
  const [tab, setTab] = useState<IssueTab>('HANDLING');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const query = useQ('ISSUES', {
    projectId,
    page: 1,
    pageSize: 50,
    ...(tab === 'ALL' ? {} : { mine: tab }),
  }, { enabled: validProjectId && allowedRole && me?.channel === 'MOBILE' });
  const parsed = issuePageSchema.safeParse(query.data);
  const issues = parsed.success ? parsed.data.items : [];
  const total = parsed.success ? parsed.data.total : 0;
  const selected = issues.find((item) => item.id === selectedId) ?? null;

  useEffect(() => {
    if (issues.length === 0) {
      setSelectedId(null);
      return;
    }
    if (selectedId === null || !issues.some((item) => item.id === selectedId)) setSelectedId(issues[0]!.id);
  }, [issues, selectedId]);

  if (!SCREEN || !validProjectId) return <Text style={styles.state}>Không tìm thấy dự án.</Text>;
  if (me?.channel !== 'MOBILE' || !allowedRole) return <Text style={styles.state}>Màn hình này dành cho thành viên có quyền trong dự án trên Mobile.</Text>;

  return (
    <View style={styles.page}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" onPress={() => router.back()} style={styles.back}><Text style={styles.backText}>‹</Text></Pressable>
        <View style={styles.headerCopy}>
          <Text style={styles.title}>{SCREEN.name}</Text>
          <Text numberOfLines={1} style={styles.subtitle}>{project?.name ?? 'Dự án'}</Text>
        </View>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs} accessibilityRole="tablist">
        {([
          ['REPORTED', 'Tôi ghi'],
          ['HANDLING', 'Tôi xử lý'],
          ['ALL', 'Tất cả'],
        ] as const).map(([value, label]) => <Pressable key={value} accessibilityRole="tab" accessibilityState={{ selected: tab === value }} onPress={() => { setTab(value); setSelectedId(null); }} style={[styles.tab, tab === value && styles.tabSelected]}>
          <Text style={[styles.tabText, tab === value && styles.tabTextSelected]}>{label}</Text>
        </Pressable>)}
      </ScrollView>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        {query.error ? <Text accessibilityRole="alert" style={styles.error}>{query.error instanceof Error ? query.error.message : 'Không tải được danh sách vướng mắc.'}</Text> : null}
        {query.isLoading ? <ActivityIndicator color={color.primary} /> : null}
        {!query.isLoading && !query.error && issues.length === 0 ? <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>Chưa có vướng mắc</Text>
          <Text style={styles.muted}>{tab === 'REPORTED' ? 'Vướng mắc do bạn ghi sẽ hiển thị tại đây.' : tab === 'HANDLING' ? 'Vướng mắc được giao cho bạn xử lý sẽ hiển thị tại đây.' : 'Vướng mắc trong phạm vi dự án sẽ hiển thị tại đây.'}</Text>
        </View> : null}
        {issues.map((issue) => <IssueCard key={issue.id} issue={issue} selected={issue.id === selectedId} onPress={() => setSelectedId(issue.id)} onOpenTask={() => router.push(`/m/tasks/${issue.taskId}` as never)} />)}
        {total > issues.length ? <Text style={styles.muted}>Đang hiển thị {issues.length} trong {total} vướng mắc.</Text> : null}
      </ScrollView>

      {selected ? <View style={styles.detailBar}>
        <Text style={styles.detailTitle} numberOfLines={1}>{selected.taskCode} · {ISSUE_STATUS_LABEL[selected.status]}</Text>
        <Text style={styles.detailText} numberOfLines={2}>{selected.content}</Text>
        <Button kind="secondary" size="compact" label="Mở Công việc" onPress={() => router.push(`/m/tasks/${selected.taskId}` as never)} />
      </View> : null}
    </View>
  );
}

function IssueCard({ issue, selected, onPress, onOpenTask }: { issue: IssueDto; selected: boolean; onPress(): void; onOpenTask(): void }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress} style={[styles.card, selected && styles.cardSelected]}>
    <View style={styles.rowBetween}>
      <Text style={styles.code}>{issue.taskCode}</Text>
      <Text style={styles.status}>{ISSUE_STATUS_LABEL[issue.status]}</Text>
    </View>
    <Text style={styles.contentText} numberOfLines={4}>{issue.content}</Text>
    <View style={styles.metaRow}>
      <Text style={styles.muted}>{ISSUE_CATEGORY_LABEL[issue.category]} · {ISSUE_LEVEL_LABEL[issue.level]}</Text>
      <Text style={[styles.blocking, !issue.isBlocking && styles.muted]}>{issue.isBlocking ? 'Chặn Công việc' : 'Không chặn'}</Text>
    </View>
    <Text style={styles.muted}>Người ghi: {issue.reporterName} · Người xử lý: {issue.handlerName}</Text>
    <Text style={styles.muted}>{fmtDateTime(issue.recordedAt)}</Text>
    {issue.externalCause !== null ? <Text style={styles.external}>{issue.externalCause ? 'Nguyên nhân ngoài Tổ' : 'Trong phạm vi Tổ'}</Text> : null}
    <Pressable accessibilityRole="link" onPress={onOpenTask} style={styles.taskLink}><Text style={styles.link}>Mở Công việc ›</Text></Pressable>
  </Pressable>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.bgMuted },
  header: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, borderBottomWidth: 1, borderColor: color.border, backgroundColor: color.bg },
  back: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  backText: { color: color.primary, fontFamily: font.family, fontSize: 28, lineHeight: 34 },
  headerCopy: { flex: 1, minWidth: 0, gap: 1 },
  title: { color: color.text, fontFamily: font.family, fontSize: 17, lineHeight: 24, fontWeight: '700' },
  subtitle: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 18 },
  tabs: { gap: 8, paddingHorizontal: 12, paddingVertical: 10 },
  tab: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 14, borderWidth: 1, borderColor: color.border, borderRadius: 18, backgroundColor: color.bg },
  tabSelected: { borderColor: color.primary, backgroundColor: color.primaryLight },
  tabText: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 18 },
  tabTextSelected: { color: color.primary, fontWeight: '700' },
  scroll: { flex: 1 },
  content: { gap: 12, padding: 12, paddingBottom: 20 },
  card: { gap: 8, padding: 14, borderWidth: 1, borderColor: color.border, borderRadius: 12, backgroundColor: color.bg },
  cardSelected: { borderWidth: 2, borderColor: color.primary },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  code: { color: color.text, fontFamily: font.family, fontSize: 13, lineHeight: 19, fontWeight: '700' },
  status: { color: '#1E40AF', fontFamily: font.family, fontSize: 12, lineHeight: 18, fontWeight: '700' },
  contentText: { color: color.text, fontFamily: font.family, fontSize: 15, lineHeight: 22, fontWeight: '600' },
  metaRow: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
  muted: { color: color.textMuted, fontFamily: font.family, fontSize: 12, lineHeight: 18 },
  blocking: { color: '#991B1B', fontFamily: font.family, fontSize: 12, lineHeight: 18, fontWeight: '700' },
  external: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, overflow: 'hidden', color: '#166534', backgroundColor: '#DCFCE7', fontFamily: font.family, fontSize: 11, lineHeight: 16, fontWeight: '600' },
  taskLink: { alignSelf: 'flex-start', minHeight: 28, justifyContent: 'center' },
  link: { color: color.primary, fontFamily: font.family, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  emptyCard: { alignItems: 'center', gap: 8, padding: 24, borderRadius: 12, backgroundColor: color.bg },
  emptyTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '700' },
  detailBar: { gap: 5, padding: 12, borderTopWidth: 1, borderColor: color.border, backgroundColor: color.bg },
  detailTitle: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '700' },
  detailText: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 18 },
  error: { color: '#991B1B', fontFamily: font.family, fontSize: 13, lineHeight: 19 },
  state: { padding: 16, color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
});
