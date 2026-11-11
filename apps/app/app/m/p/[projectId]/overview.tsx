// MH-M16 Bảng tổng quan dự án (Mobile)
import { useMemo, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import {
  ISSUE_LEVELS,
  ISSUE_LEVEL_LABEL,
  TASK_STATUSES,
  TASK_STATUS_LABEL,
  SCREENS,
  type IssueLevel,
  type TaskStatus,
} from '@vinacon/shared';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { z } from 'zod';
import { useQ } from '../../../../src/api/hooks';
import { fmtDateTime, fmtNumber } from '../../../../src/format';
import { overviewSchema, type OverviewData } from '../../../../src/overview';
import { useSession } from '../../../../src/session';
import { SelectField, type SelectOption } from '../../../../src/ui/SelectField';
import { TaskStatusChip } from '../../../../src/ui/TaskStatusChip';
import { color, font } from '../../../../src/ui/theme';

export const SCREEN = SCREENS.find((screen) => screen.code === 'MH-M16')!;

const structureSchema = z.object({
  sections: z.array(z.object({
    id: z.number(),
    code: z.string(),
    name: z.string(),
    isActive: z.boolean(),
    areas: z.array(z.object({ id: z.number(), code: z.string(), name: z.string(), isActive: z.boolean() })),
  })),
});

type AreaOption = { id: number; code: string; name: string; sectionId: number; sectionCode: string; sectionName: string };
type MetricCardProps = { label: string; value: string; note?: string; onPress?: () => void };
type StatusRow = { status: TaskStatus; count: number };
type IssueLevelRow = { level: IssueLevel; count: number };
type AreaSummary = OverviewData['completionByArea'][number];

export default function MobileProjectOverviewScreen() {
  const { projectId: rawProjectId } = useLocalSearchParams<{ projectId: string }>();
  const projectId = Number(rawProjectId);
  const validProjectId = Number.isSafeInteger(projectId) && projectId > 0;
  const { me } = useSession();
  const projectMember = me?.projects.find((item) => item.id === projectId);
  const canView = Boolean(projectMember?.roles.some((role) => ['PROJECT_MANAGER', 'COORDINATOR', 'QC'].includes(role)))
    && me?.channel === 'MOBILE';
  const isCoordinator = Boolean(projectMember?.roles.includes('COORDINATOR'));
  const canOpenTaskList = Boolean(projectMember?.roles.includes('PROJECT_MANAGER') || projectMember?.roles.includes('COORDINATOR'));
  const allowedAreaIds = new Set(projectMember?.areaIds ?? []);
  const [selectedLocation, setSelectedLocation] = useState('');
  const location = useMemo(() => {
    if (selectedLocation.startsWith('section:')) return { sectionId: Number(selectedLocation.slice('section:'.length)) };
    if (selectedLocation.startsWith('area:')) return { areaId: Number(selectedLocation.slice('area:'.length)) };
    return {};
  }, [selectedLocation]);
  const overviewQuery = useQ('OVERVIEW', {
    projectId,
    ...location,
    ...(isCoordinator ? { myAreasOnly: true } : {}),
  }, { enabled: validProjectId && canView });
  const structureQuery = useQ('PROJECT_STRUCTURE', { projectId }, { enabled: validProjectId && canView });
  const overview = overviewSchema.safeParse(overviewQuery.data);
  const data = overview.success ? overview.data : null;
  const structure = structureSchema.safeParse(structureQuery.data);
  const sections = structure.success ? structure.data.sections.filter((section) => section.isActive) : [];
  const allAreas: AreaOption[] = sections.flatMap((section) => section.areas
    .filter((area) => area.isActive && (!isCoordinator || allowedAreaIds.has(area.id)))
    .map((area) => ({ ...area, sectionId: section.id, sectionCode: section.code, sectionName: section.name })));
  const visibleSections = isCoordinator
    ? sections.filter((section) => section.areas.some((area) => allowedAreaIds.has(area.id)))
    : sections;
  const locationOptions: SelectOption[] = [
    { value: '', label: 'Tất cả' },
    ...visibleSections.flatMap((section) => [
      { value: `section:${section.id}`, label: `${section.code} · ${section.name}` },
      ...allAreas.filter((area) => area.sectionId === section.id).map((area) => ({
        value: `area:${area.id}`,
        label: `${section.code} · ${area.code} ${area.name}`,
      })),
    ]),
  ];
  const completedStatus = TASK_STATUSES.find((status) => TASK_STATUS_LABEL[status] === 'Hoàn tất');
  const completedCount = data && completedStatus ? data.tasksByStatus[completedStatus] ?? 0 : 0;
  const activeCount = data ? data.totalTaskCount - data.cancelledTaskCount : 0;
  const openIssueCount = data ? Object.values(data.openIssuesByLevel).reduce((sum, count) => sum + count, 0) : 0;
  const statusRows: StatusRow[] = data
    ? TASK_STATUSES.map((status) => ({ status, count: data.tasksByStatus[status] ?? 0 })).filter((row) => row.count > 0)
    : [];
  const issueLevelRows: IssueLevelRow[] = data
    ? ISSUE_LEVELS.map((level) => ({ level, count: data.openIssuesByLevel[level] ?? 0 }))
    : [];
  const error = overviewQuery.error ?? structureQuery.error;

  function go(path: string, params: Record<string, string | number | undefined>) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== '') query.set(key, String(value));
    router.push(`${path}${query.size ? `?${query.toString()}` : ''}` as never);
  }

  function openTasks(params: Record<string, string | number | undefined>) {
    if (!canOpenTaskList) return;
    go(`/m/p/${projectId}/tasks`, { ...location, ...params });
  }

  function openIssues(ids: number[], level?: IssueLevel) {
    if (ids.length === 0) return;
    go(`/m/p/${projectId}/issues`, { ...(level ? { level } : {}), ids: ids.join(',') });
  }

  function openQueue() {
    if (projectMember?.roles.includes('QC')) {
      if (data && data.queueRequestIds.length > 0) go(`/m/p/${projectId}/inspection-queue`, { requestIds: data.queueRequestIds.join(',') });
      else router.push(`/m/p/${projectId}/inspection-queue` as never);
      return;
    }
    if (data && data.queueTaskIds.length > 0) openTasks({ ids: data.queueTaskIds.join(',') });
  }

  if (!validProjectId) return <Text style={styles.state}>Không tìm thấy dự án.</Text>;
  if (!canView) return <Text style={styles.state}>Bạn không có quyền xem tổng quan dự án trên Mobile.</Text>;

  const cards: MetricCardProps[] = data ? [
    { label: 'Công việc', value: fmtNumber(data.totalTaskCount), note: `Đã hủy: ${fmtNumber(data.cancelledTaskCount)}`, onPress: canOpenTaskList ? () => openTasks({}) : undefined },
    { label: 'Tỷ lệ Hoàn tất', value: activeCount > 0 ? `${fmtNumber((completedCount * 100) / activeCount)}%` : 'Chưa có', note: `${fmtNumber(completedCount)}/${fmtNumber(activeCount)}, không tính Đã hủy`, onPress: canOpenTaskList && completedStatus ? () => openTasks({ status: completedStatus }) : undefined },
    { label: 'Quá hạn', value: fmtNumber(data.overdueCount), onPress: canOpenTaskList ? () => openTasks({ warning: 'OVERDUE' }) : undefined },
    { label: 'Vướng mắc đang mở', value: fmtNumber(openIssueCount), note: `Quá hạn: ${fmtNumber(data.overdueIssues)}`, onPress: openIssueCount > 0 ? () => openIssues(ISSUE_LEVELS.flatMap((level) => data.openIssueIdsByLevel[level] ?? [])) : undefined },
    { label: 'Hàng chờ QC', value: fmtNumber(data.queueCount), note: `Chờ lâu nhất: ${data.longestWaitHours === null ? 'Chưa có' : `${fmtNumber(data.longestWaitHours)} giờ`}`, onPress: projectMember?.roles.includes('QC') || data.queueTaskIds.length > 0 ? openQueue : undefined },
    { label: 'Đạt ở lần kiểm đầu', value: data.firstPassRateThisWeek.rate === null ? 'Chưa có' : `${fmtNumber(data.firstPassRateThisWeek.rate)}%`, note: 'Tuần này', onPress: canOpenTaskList && data.firstPassRateThisWeek.taskIds.length > 0 ? () => openTasks({ ids: data.firstPassRateThisWeek.taskIds.join(',') }) : undefined },
  ] : [];

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Text style={styles.title}>Tổng quan dự án</Text>
      <SelectField
        label="Hạng mục, khu vực"
        value={selectedLocation}
        options={locationOptions}
        placeholder="Tất cả"
        onChange={setSelectedLocation}
        style={styles.select}
      />
      <Text style={styles.timestamp}>
        {data ? `Số liệu tính lúc ${fmtDateTime(data.generatedAt)} · cùng số với Bảng tổng quan dự án trên Web khi cùng bộ lọc` : 'Đang cập nhật số liệu…'}
      </Text>
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error instanceof Error ? error.message : 'Không tải được tổng quan dự án.'}</Text> : null}
      {overviewQuery.isLoading && !data ? <View style={styles.loading}><ActivityIndicator color={color.primary} /><Text style={styles.muted}>Đang tính số liệu dự án…</Text></View> : null}
      {data ? <>
        <View style={styles.grid}>{cards.map((card) => <MetricCard key={card.label} {...card} />)}</View>

        <View style={styles.panel}>
          <Text style={styles.panelTitle}>Theo trạng thái</Text>
          {statusRows.map((row) => <View key={row.status} style={styles.statusRow}>
            <TaskStatusChip status={row.status} />
            {canOpenTaskList
              ? <Pressable accessibilityRole="button" onPress={() => openTasks({ status: row.status })}><Text style={styles.linkText}>{fmtNumber(row.count)}</Text></Pressable>
              : <Text style={styles.valueText}>{fmtNumber(row.count)}</Text>}
          </View>)}
          {statusRows.length === 0 ? <Text style={styles.muted}>Chưa có Công việc.</Text> : null}
        </View>

        <View style={styles.panel}>
          <Text style={styles.panelTitle}>Tỷ lệ Hoàn tất theo khu vực</Text>
          {data.completionByArea.map((area) => <AreaRow key={area.areaId} area={area} canOpenTaskList={canOpenTaskList} openTasks={openTasks} />)}
          {data.completionByArea.length === 0 ? <Text style={styles.muted}>Chưa có khu vực trong phạm vi lọc.</Text> : null}
        </View>

        <View style={styles.panel}>
          <Text style={styles.panelTitle}>Vướng mắc đang mở theo cấp</Text>
          {issueLevelRows.map((row) => <View key={row.level} style={styles.summaryRow}>
            <Text style={styles.rowLabel}>{ISSUE_LEVEL_LABEL[row.level]}</Text>
            {row.count > 0
              ? <Pressable accessibilityRole="button" onPress={() => openIssues(data.openIssueIdsByLevel[row.level] ?? [], row.level)}><Text style={styles.linkText}>{fmtNumber(row.count)}</Text></Pressable>
              : <Text style={styles.valueText}>{fmtNumber(row.count)}</Text>}
          </View>)}
          <Text style={styles.overdueNote}>Quá hạn: {fmtNumber(data.overdueIssues)}</Text>
        </View>
      </> : null}
    </ScrollView>
  );
}

function MetricCard({ label, value, note, onPress }: MetricCardProps) {
  return (
    <Pressable accessibilityRole={onPress ? 'button' : undefined} disabled={!onPress} onPress={onPress} style={styles.card}>
      <Text style={styles.cardLabel}>{label}</Text>
      <Text style={[styles.cardValue, value === 'Chưa có' && styles.cardEmptyValue]}>{value}</Text>
      {note ? <Text numberOfLines={2} style={styles.cardNote}>{note}</Text> : <View style={styles.cardNoteSpacer} />}
      {onPress ? <Text style={styles.cardLink}>Xem ›</Text> : <View style={styles.cardLinkSpacer} />}
    </Pressable>
  );
}

function AreaRow({ area, canOpenTaskList, openTasks }: { area: AreaSummary; canOpenTaskList: boolean; openTasks(params: Record<string, string | number | undefined>): void }) {
  const ratio = area.completionRate === null
    ? 'Chưa có'
    : `${fmtNumber(area.completedCount)}/${fmtNumber(area.totalActiveCount)} · ${fmtNumber(area.completionRate)}%`;
  const content = <>
    <Text numberOfLines={1} style={styles.areaLabel}>{area.areaCode} {area.areaName} · {area.sectionCode}</Text>
    <Text style={area.completionRate === null ? styles.valueText : styles.linkText}>{ratio}</Text>
  </>;
  return canOpenTaskList && area.totalActiveCount > 0
    ? <Pressable accessibilityRole="button" onPress={() => openTasks({ sectionId: area.sectionId, areaId: area.areaId })} style={styles.summaryRow}>{content}</Pressable>
    : <View style={styles.summaryRow}>{content}</View>;
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, gap: 12, padding: 16, paddingBottom: 24, backgroundColor: '#F3F4F6' },
  title: { color: '#1A1A1A', fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '600' },
  select: { minHeight: 48 },
  timestamp: { color: '#5C5C5C', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 },
  card: { width: '48%', minHeight: 138, justifyContent: 'space-between', gap: 6, padding: 12, borderRadius: 12, backgroundColor: '#FFFFFF' },
  cardLabel: { color: '#5C5C5C', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  cardValue: { color: '#1D4ED8', fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '600' },
  cardEmptyValue: { color: '#5C5C5C' },
  cardNote: { minHeight: 32, color: '#5C5C5C', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  cardNoteSpacer: { minHeight: 32 },
  cardLink: { color: '#1D4ED8', fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '500' },
  cardLinkSpacer: { height: 18 },
  panel: { gap: 8, padding: 12, borderRadius: 12, backgroundColor: '#FFFFFF' },
  panelTitle: { color: '#1A1A1A', fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  statusRow: { minHeight: 27, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  summaryRow: { minHeight: 28, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  areaLabel: { flex: 1, color: '#1A1A1A', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  rowLabel: { flex: 1, color: '#1A1A1A', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  linkText: { color: '#1D4ED8', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  valueText: { color: '#1A1A1A', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  overdueNote: { color: '#5C5C5C', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  loading: { minHeight: 160, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 },
  muted: { color: '#5C5C5C', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  error: { color: '#991B1B', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  state: { padding: 16, color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
});
