// MH-M17 Theo dõi Công việc (Mobile)
import { useEffect, useMemo, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import {
  SCREENS,
  TASK_STATUS_LABEL,
  TASK_STATUSES,
  TASK_TRACKING_REASON_FILTERS,
  TASK_TRACKING_REASON_FILTER_LABEL,
  WARNING_LABEL,
  listViewCountsSchema,
  taskCardSchema,
  type TaskStatus,
  type TaskTrackingReasonFilter,
} from '@vinacon/shared';
import { Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { z } from 'zod';
import { useQ } from '../../../../src/api/hooks';
import { useSession } from '../../../../src/session';
import { TaskCard } from '../../../../src/ui/TaskCard';
import { SelectField, type SelectOption } from '../../../../src/ui/SelectField';
import { color, font } from '../../../../src/ui/theme';
import { RetainedListTabs, ProcessedTaskSearchHint } from '../../../../src/ui/RetainedListTabs';
import { useRetainedListView } from '../../../../src/api/use-retained-list-view';

export const SCREEN = SCREENS.find((screen) => screen.code === 'MH-M17')!;

const trackingSchema = z.object({ items: z.array(taskCardSchema), total: z.number(), viewCounts: listViewCountsSchema });
const structureSchema = z.object({
  sections: z.array(z.object({
    id: z.number(),
    code: z.string(),
    name: z.string(),
    isActive: z.boolean(),
    areas: z.array(z.object({
      id: z.number(),
      code: z.string(),
      name: z.string(),
      isActive: z.boolean(),
    })),
  })),
});

const warningFilters = ['OVERDUE', 'DUE_SOON', 'BLOCKING_ISSUE', 'ATTENTION'] as const;
type WarningFilter = (typeof warningFilters)[number];
type SearchParam = string | string[] | undefined;
type Filters = {
  sectionId: string;
  areaId: string;
  status: TaskStatus | '';
  warning: WarningFilter | '';
  reason: TaskTrackingReasonFilter | '';
  q: string;
  myAreasOnly: boolean;
};

const pageSize = 50;

export default function MobileTaskTrackingScreen() {
  const {
    projectId: projectIdParam,
    sectionId: sectionIdParam,
    areaId: areaIdParam,
    status: statusParam,
    warning: warningParam,
    reason: reasonParam,
    myAreasOnly: myAreasOnlyParam,
    ids: idsParam,
  } = useLocalSearchParams<{
    projectId: string;
    sectionId?: SearchParam;
    areaId?: SearchParam;
    status?: SearchParam;
    warning?: SearchParam;
    reason?: SearchParam;
    myAreasOnly?: SearchParam;
    ids?: SearchParam;
  }>();
  const projectId = Number(projectIdParam);
  const validProjectId = Number.isSafeInteger(projectId) && projectId > 0;
  const { me } = useSession();
  const [view, setView] = useRetainedListView(`vinacon:list-view:task-tracking:${projectId}:${me?.accountId ?? 0}`);
  const project = me?.projects.find((item) => item.id === projectId);
  const canCoordinate = Boolean(project?.roles.includes('COORDINATOR'));
  const canView = Boolean(project?.roles.some((role) => role === 'COORDINATOR' || role === 'PROJECT_MANAGER'))
    && me?.channel === 'MOBILE';
  const [filters, setFilters] = useState<Filters>(() => ({
    sectionId: positiveId(firstParam(sectionIdParam)),
    areaId: positiveId(firstParam(areaIdParam)),
    status: parseStatus(firstParam(statusParam)),
    warning: parseWarning(firstParam(warningParam)),
    reason: parseReason(firstParam(reasonParam)),
    q: '',
    myAreasOnly: firstParam(myAreasOnlyParam) === 'false' ? false : true,
  }));

  useEffect(() => {
    setFilters((current) => ({
      ...current,
      sectionId: positiveId(firstParam(sectionIdParam)),
      areaId: positiveId(firstParam(areaIdParam)),
      status: parseStatus(firstParam(statusParam)),
      warning: parseWarning(firstParam(warningParam)),
      reason: parseReason(firstParam(reasonParam)),
      myAreasOnly: canCoordinate
        ? firstParam(myAreasOnlyParam) === 'false' ? false
          : firstParam(myAreasOnlyParam) === 'true' ? true : current.myAreasOnly
        : false,
    }));
  }, [sectionIdParam, areaIdParam, statusParam, warningParam, reasonParam, myAreasOnlyParam, canCoordinate]);

  const trackingParams = useMemo(() => ({
    projectId,
    page: 1,
    pageSize,
    warningsFirst: true,
    view,
    ...(filters.sectionId ? { sectionId: Number(filters.sectionId) } : {}),
    ...(filters.areaId ? { areaId: Number(filters.areaId) } : {}),
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.warning ? { warning: filters.warning } : {}),
    ...(filters.reason ? { reason: filters.reason } : {}),
    ...(firstParam(idsParam) ? { ids: firstParam(idsParam) } : {}),
    ...(filters.q.trim() ? { q: filters.q.trim() } : {}),
    ...(canCoordinate ? { myAreasOnly: filters.myAreasOnly } : {}),
    }), [projectId, filters, canCoordinate, idsParam, view]);
  const trackingQuery = useQ('TASK_TRACKING', trackingParams, { enabled: validProjectId && canView, allPages: true });
  const structureQuery = useQ('PROJECT_STRUCTURE', { projectId }, { enabled: validProjectId && canView });
  const tracking = trackingSchema.safeParse(trackingQuery.data);
  const structure = structureSchema.safeParse(structureQuery.data);
  const tasks = tracking.success ? tracking.data.items : [];
  const total = tracking.success ? tracking.data.total : 0;
  const viewCounts = tracking.success ? tracking.data.viewCounts : { open: 0, processed: 0, total: 0 };
  const sections = structure.success ? structure.data.sections.filter((section) => section.isActive) : [];

  const locationOptions: SelectOption[] = [
    { value: '', label: 'Tất cả hạng mục, khu vực' },
    ...sections.flatMap((section) => [
      { value: `section:${section.id}`, label: `${section.code} · ${section.name}` },
      ...section.areas.filter((area) => area.isActive).map((area) => ({
        value: `area:${area.id}`,
        label: `${section.code} · ${area.code} ${area.name}`,
      })),
    ]),
  ];
  const selectedLocation = filters.areaId
    ? `area:${filters.areaId}`
    : filters.sectionId ? `section:${filters.sectionId}` : '';
  const statusOptions: SelectOption[] = TASK_STATUSES.map((status) => ({
    value: status,
    label: TASK_STATUS_LABEL[status],
  }));
  const reasonOptions: SelectOption[] = [
    { value: '', label: 'Tất cả lý do' },
    ...TASK_TRACKING_REASON_FILTERS.map((reason) => ({ value: reason, label: TASK_TRACKING_REASON_FILTER_LABEL[reason] })),
  ];

  function selectLocation(value: string) {
    clearDrilldownFilter();
    if (value.startsWith('section:')) {
      setFilters((current) => ({ ...current, sectionId: value.slice('section:'.length), areaId: '' }));
      return;
    }
    if (value.startsWith('area:')) {
      const areaId = value.slice('area:'.length);
      const parent = sections.find((section) => section.areas.some((area) => String(area.id) === areaId));
      setFilters((current) => ({ ...current, sectionId: parent ? String(parent.id) : '', areaId }));
      return;
    }
    setFilters((current) => ({ ...current, sectionId: '', areaId: '' }));
  }

  function updateFilters(update: (current: Filters) => Filters) {
    clearDrilldownFilter();
    setFilters(update);
  }

  function clearDrilldownFilter() {
    if (firstParam(idsParam)) router.setParams({ ids: undefined });
  }

  const error = trackingQuery.error ?? structureQuery.error;

  return (
    <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
      <View style={styles.heading}>
        <Text style={styles.title}>{SCREEN.name}</Text>
        {tracking.success ? <Text style={styles.total}>{`${total} Công việc`}</Text> : null}
      </View>
      <RetainedListTabs value={view} counts={viewCounts} onChange={setView} taskLabels />
      {view === 'OPEN' ? <ProcessedTaskSearchHint query={filters.q} counts={viewCounts} onView={() => setView('PROCESSED')} /> : null}
        {firstParam(idsParam) ? <View style={styles.drilldownNotice}>
          <Text style={styles.drilldownText}>Danh sách mở từ số liệu tổng quan.</Text>
          <Pressable accessibilityRole="button" onPress={() => router.replace(`/m/p/${projectId}/tasks` as never)}><Text style={styles.drilldownLink}>Bỏ lọc</Text></Pressable>
        </View> : null}

      {!canView ? <Text accessibilityRole="alert" style={styles.error}>Bạn không có quyền theo dõi Công việc trên Mobile trong dự án này.</Text> : null}
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error instanceof Error ? error.message : 'Không tải được dữ liệu theo dõi Công việc.'}</Text> : null}

      <View style={styles.filterPanel}>
        <SelectField
          label="Hạng mục / Khu vực"
          value={selectedLocation}
          options={locationOptions}
          placeholder="Tất cả hạng mục, khu vực"
          onChange={selectLocation}
          style={styles.select}
        />
        <View style={styles.filterGroup}>
          <Text style={styles.label}>Cảnh báo</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.warningFilters}>
            <WarningFilterButton
              label="Tất cả"
              selected={filters.warning === ''}
              onPress={() => updateFilters((current) => ({ ...current, warning: '' }))}
            />
            {warningFilters.map((warning) => (
              <WarningFilterButton
                key={warning}
                label={WARNING_LABEL[warning]}
                selected={filters.warning === warning}
                onPress={() => updateFilters((current) => ({ ...current, warning }))}
              />
            ))}
          </ScrollView>
        </View>
        <SelectField
          label="Lý do"
          value={filters.reason}
          options={reasonOptions}
          placeholder="Tất cả lý do"
          onChange={(value) => updateFilters((current) => ({ ...current, reason: parseReason(value) }))}
          style={styles.select}
        />
        <SelectField
          label="Trạng thái"
          value={filters.status}
          options={statusOptions}
          placeholder="Tất cả trạng thái"
          onChange={(value) => updateFilters((current) => ({ ...current, status: parseStatus(value) }))}
          style={styles.select}
        />
        <View style={styles.filterGroup}>
          <Text style={styles.label}>Tìm Công việc</Text>
          <TextInput
            accessibilityLabel="Tìm theo mã hoặc tên Công việc"
            value={filters.q}
            onChangeText={(value) => updateFilters((current) => ({ ...current, q: value }))}
            placeholder="Mã hoặc tên Công việc"
            style={styles.searchInput}
          />
        </View>
        {canCoordinate ? (
          <View style={styles.scopeToggle}>
            <Text style={styles.scopeLabel}>Chỉ khu vực phụ trách</Text>
            <Switch
              accessibilityLabel="Chỉ khu vực phụ trách"
              value={filters.myAreasOnly}
              onValueChange={(value) => updateFilters((current) => ({ ...current, myAreasOnly: value }))}
            />
          </View>
        ) : null}
      </View>

      {trackingQuery.isLoading ? <Text style={styles.muted}>Đang tải danh sách Công việc…</Text> : null}
      {!trackingQuery.isLoading && !error && tasks.length === 0 ? (
        <View style={styles.emptyState}>
          <Text style={styles.emptyTitle}>{filters.warning || filters.reason || filters.status || filters.sectionId || filters.areaId || filters.q.trim()
            ? 'Chưa có Công việc phù hợp với bộ lọc.'
            : 'Dự án chưa có Công việc nào.'}</Text>
        </View>
      ) : null}
      <View style={styles.taskList}>
        {tasks.map((task) => (
          <View key={task.id} style={task.status === 'COMPLETED' || task.status === 'CANCELLED' ? styles.processedCard : undefined}>
            <TaskCard
              task={task}
              onAction={() => undefined}
              onPress={() => router.push(`/m/tasks/${task.id}` as never)}
              showCrew
              showProgress
              trackingLayout
            />
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

function WarningFilterButton({ label, selected, onPress }: { label: string; selected: boolean; onPress(): void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.warningButton, selected && styles.warningButtonSelected]}
    >
      <Text style={[styles.warningButtonText, selected && styles.warningButtonTextSelected]}>{label}</Text>
    </Pressable>
  );
}

function firstParam(value: SearchParam): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function positiveId(value: string | undefined): string {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? String(parsed) : '';
}

function parseStatus(value: string | undefined): TaskStatus | '' {
  return TASK_STATUSES.find((status) => status === value) ?? '';
}

function parseWarning(value: string | undefined): WarningFilter | '' {
  return warningFilters.find((warning) => warning === value) ?? '';
}

function parseReason(value: string | undefined): TaskTrackingReasonFilter | '' {
  return TASK_TRACKING_REASON_FILTERS.find((reason) => reason === value) ?? '';
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, gap: 14, padding: 16, backgroundColor: color.bg },
  heading: { gap: 3 },
  title: { color: color.text, fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '600' },
  total: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
    drilldownNotice: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: 12, borderRadius: 8, backgroundColor: '#EFF6FF' },
    drilldownText: { flex: 1, color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
    drilldownLink: { color: color.primary, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  filterPanel: { gap: 14, padding: 14, borderWidth: 1, borderColor: color.border, borderRadius: 10, backgroundColor: color.bg },
  filterGroup: { gap: 6 },
  label: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  select: { minHeight: 48 },
  warningFilters: { flexDirection: 'row', gap: 8, paddingRight: 4 },
  warningButton: { minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, borderWidth: 1, borderColor: color.border, borderRadius: 24, backgroundColor: color.bg },
  warningButtonSelected: { borderColor: color.primary, backgroundColor: color.primaryLight },
  warningButtonText: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  warningButtonTextSelected: { color: color.primary, fontWeight: '600' },
  searchInput: { minHeight: 48, borderWidth: 1, borderColor: color.border, borderRadius: 8, paddingHorizontal: 12, color: color.text, fontFamily: font.family, fontSize: 16, outlineWidth: 0 },
  scopeToggle: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  scopeLabel: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  taskList: { gap: 12 },
  processedCard: { opacity: 0.55 },
  muted: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  error: { color: '#991B1B', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  emptyState: { padding: 20, borderWidth: 1, borderColor: color.border, borderRadius: 10, backgroundColor: color.bgMuted },
  emptyTitle: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24, textAlign: 'center' },
});
