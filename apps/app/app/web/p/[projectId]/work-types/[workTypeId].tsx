// MH-W12 Danh mục chất lượng
import { useEffect, useMemo, useRef, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import {
  CATALOG_STATUS_LABEL,
  CATALOG_STATUSES,
  CHECKLIST_GROUPS,
  CHECKLIST_GROUP_LABEL,
  POINT_TIMING_LABEL,
  POINT_TIMINGS,
  SCREENS,
  catalogVersionSchema,
  type ChecklistGroup,
  type PointTiming,
} from '@vinacon/shared';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { z } from 'zod';
import { useCmd, useQ } from '../../../../../src/api/hooks';
import { useRetainedListView } from '../../../../../src/api/use-retained-list-view';
import { useSession } from '../../../../../src/session';
import { Button } from '../../../../../src/ui/Button';
import { ConfirmDialog } from '../../../../../src/ui/ConfirmDialog';
import { Field } from '../../../../../src/ui/Field';
import { SelectField, type SelectOption } from '../../../../../src/ui/SelectField';
import { StatusChip } from '../../../../../src/ui/StatusChip';
import { RetainedListTabs } from '../../../../../src/ui/RetainedListTabs';
import { catalogNoteForDisplay, catalogVersionCounts, catalogVersionsForView } from '../../../../../src/ui/catalog-version-history';
import { color, font } from '../../../../../src/ui/theme';

const SCREEN = SCREENS.find((screen) => screen.code === 'MH-W12')!;

const catalogVersionsSchema = z.array(z.object({
  id: z.number(),
  versionNo: z.number(),
  status: z.enum(CATALOG_STATUSES),
  draftedByName: z.string(),
  issuedByName: z.string().nullable(),
  issuedAt: z.string().nullable(),
  supersededAt: z.string().nullable(),
  taskCount: z.number().int().nonnegative(),
  changeNote: z.string().nullable(),
  returnReason: z.string().nullable(),
}));

const workTypesSchema = z.array(z.object({
  id: z.number(),
  code: z.string(),
  name: z.string(),
  effectiveVersionId: z.number().nullable(),
  effectiveVersionNo: z.number().nullable(),
  openVersion: z.object({ id: z.number(), status: z.enum(CATALOG_STATUSES), versionNo: z.number() }).nullable(),
}));

type CatalogVersion = z.infer<typeof catalogVersionSchema>;
type CatalogVersionRow = z.infer<typeof catalogVersionsSchema>[number];
type ChecklistDraft = { key: string; group: ChecklistGroup; content: string; isMandatory: boolean };
type CriterionDraft = { key: string; content: string; methodTolerance: string };
type InspectionPointDraft = { key: string; name: string; timing: PointTiming; criteria: CriterionDraft[] };
type ConfirmAction = 'submit' | 'issue' | 'return' | 'delete';

const groupOptions: SelectOption[] = CHECKLIST_GROUPS.map((group) => ({ value: group, label: CHECKLIST_GROUP_LABEL[group] }));
const timingOptions: SelectOption[] = POINT_TIMINGS.map((timing) => ({ value: timing, label: POINT_TIMING_LABEL[timing] }));

function statusColor(status: CatalogVersionRow['status']): 'green' | 'yellow' | 'blue' | 'gray' {
  if (status === 'EFFECTIVE') return 'green';
  if (status === 'DRAFT') return 'yellow';
  if (status === 'PENDING') return 'blue';
  return 'gray';
}

function displayDate(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(date);
}

export default function QualityCatalogScreen() {
  const params = useLocalSearchParams<{ projectId: string; workTypeId: string }>();
  const projectId = Number(params.projectId);
  const workTypeId = Number(params.workTypeId);
  const { width } = useWindowDimensions();
  // WebShell reserves 240 px for its desktop navigation and 48 px for page padding.
  // Stack the editor and history before that reduced content width becomes cramped.
  const isNarrow = width < 1024;
  const session = useSession();
  const project = session.me?.projects.find((item) => item.id === projectId);
  const isClosed = project?.status === 'CLOSED';
  const isQc = Boolean(project?.roles.includes('QC'));
  const isManager = Boolean(project?.roles.includes('PROJECT_MANAGER'));
  const canView = isQc || isManager;
  const [selectedVersionId, setSelectedVersionId] = useState('');
  const [versionView, setVersionView] = useRetainedListView(`vinacon:list-view:catalog-versions:${projectId}:${workTypeId}:${session.me?.accountId ?? 0}`);
  const [changeNote, setChangeNote] = useState('');
  const [checklistItems, setChecklistItems] = useState<ChecklistDraft[]>([]);
  const [inspectionPoints, setInspectionPoints] = useState<InspectionPointDraft[]>([]);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);
  const [message, setMessage] = useState<{ text: string; kind: 'error' | 'success' } | null>(null);
  const keyCounter = useRef(0);

  const workTypesQuery = useQ('WORK_TYPES', { projectId }, {
    enabled: Number.isInteger(projectId) && projectId > 0 && canView,
  });
  const versionsQuery = useQ('CATALOG_VERSIONS', { workTypeId }, {
    enabled: Number.isInteger(workTypeId) && workTypeId > 0 && canView,
  });
  const versionId = Number(selectedVersionId);
  const detailQuery = useQ('CATALOG_VERSION', { versionId }, {
    enabled: Number.isInteger(versionId) && versionId > 0 && canView,
  });

  const createDraft = useCmd('CATALOG_DRAFT_CREATE', { invalidate: ['CATALOG_VERSIONS', 'CATALOG_VERSION', 'WORK_TYPES'] });
  const saveDraft = useCmd('CATALOG_DRAFT_SAVE', { invalidate: ['CATALOG_VERSIONS', 'CATALOG_VERSION', 'WORK_TYPES'] });
  const deleteDraft = useCmd('CATALOG_DRAFT_DELETE', { invalidate: ['CATALOG_VERSIONS', 'CATALOG_VERSION', 'WORK_TYPES'] });
  const submitDraft = useCmd('CATALOG_SUBMIT', { invalidate: ['CATALOG_VERSIONS', 'CATALOG_VERSION', 'WORK_TYPES'] });
  const issueDraft = useCmd('CATALOG_ISSUE', { invalidate: ['CATALOG_VERSIONS', 'CATALOG_VERSION', 'WORK_TYPES'] });
  const returnDraft = useCmd('CATALOG_RETURN', { invalidate: ['CATALOG_VERSIONS', 'CATALOG_VERSION', 'WORK_TYPES'] });

  const parsedWorkTypes = useMemo(() => workTypesSchema.safeParse(workTypesQuery.data ?? []), [workTypesQuery.data]);
  const workType = parsedWorkTypes.success ? parsedWorkTypes.data.find((item) => item.id === workTypeId) : undefined;
  const parsedVersions = useMemo(() => catalogVersionsSchema.safeParse(versionsQuery.data ?? []), [versionsQuery.data]);
  const versions = parsedVersions.success ? parsedVersions.data : [];
  const visibleVersions = useMemo(() => catalogVersionsForView(versions, versionView), [versions, versionView]);
  const versionViewCounts = useMemo(() => catalogVersionCounts(versions), [versions]);
  const parsedDetail = useMemo(() => catalogVersionSchema.safeParse(detailQuery.data), [detailQuery.data]);
  const detail = parsedDetail.success ? parsedDetail.data : undefined;
  const selectedVersion = versions.find((version) => String(version.id) === selectedVersionId);
  const displayedChangeNote = catalogNoteForDisplay(selectedVersion?.changeNote ?? null);
  const displayedReturnReason = catalogNoteForDisplay(detail?.returnReason ?? null);
  const isEditing = Boolean(isQc && !isClosed && detail?.status === 'DRAFT');
  const hasOpenVersion = versions.some((version) => version.status === 'DRAFT' || version.status === 'PENDING');
  const currentEffectiveVersion = versions.find((version) => version.status === 'EFFECTIVE');
  const canCreateDraft = Boolean(isQc && !isClosed && !hasOpenVersion);
  const saving = createDraft.isPending || saveDraft.isPending || deleteDraft.isPending
    || submitDraft.isPending || issueDraft.isPending || returnDraft.isPending;
  const anyPointHasBlankField = inspectionPoints.some((point) =>
    !point.name.trim() || point.criteria.length === 0 || point.criteria.some((criterion) => !criterion.content.trim()),
  );
  const canSubmit = inspectionPoints.some((point) => point.timing === 'AFTER') && !anyPointHasBlankField;

  useEffect(() => {
    if (versions.length === 0) {
      if (selectedVersionId) setSelectedVersionId('');
      return;
    }
    if (versions.some((version) => String(version.id) === selectedVersionId)) return;
    setSelectedVersionId(String(versions[0].id));
  }, [versions, selectedVersionId]);

  useEffect(() => {
    if (!detail) return;
    setChangeNote(catalogNoteForDisplay(detail.changeNote) ?? '');
    setChecklistItems(detail.checklistItems.map((item) => ({
      key: String(item.id),
      group: item.group,
      content: item.content,
      isMandatory: item.isMandatory,
    })));
    setInspectionPoints(detail.inspectionPoints.map((point) => ({
      key: String(point.id),
      name: point.name,
      timing: point.timing,
      criteria: point.criteria.map((criterion) => ({
        key: String(criterion.id),
        content: criterion.content,
        methodTolerance: criterion.methodTolerance ?? '',
      })),
    })));
  }, [detail, detailQuery.dataUpdatedAt]);

  function makeKey(): string {
    keyCounter.current += 1;
    return `new-${keyCounter.current}`;
  }

  function showError(error: unknown, fallback: string) {
    setMessage({ text: error instanceof Error ? error.message : fallback, kind: 'error' });
  }

  function editChecklist(key: string, values: Partial<Omit<ChecklistDraft, 'key'>>) {
    setChecklistItems((items) => items.map((item) => item.key === key ? { ...item, ...values } : item));
  }

  function editPoint(key: string, values: Partial<Omit<InspectionPointDraft, 'key'>>) {
    setInspectionPoints((points) => points.map((point) => point.key === key ? { ...point, ...values } : point));
  }

  function editCriterion(pointKey: string, criterionKey: string, values: Partial<Omit<CriterionDraft, 'key'>>) {
    setInspectionPoints((points) => points.map((point) => point.key === pointKey ? {
      ...point,
      criteria: point.criteria.map((criterion) => criterion.key === criterionKey ? { ...criterion, ...values } : criterion),
    } : point));
  }

  function draftInput() {
    return {
      versionId,
      changeNote: changeNote.trim(),
      checklistItems: checklistItems.map(({ group, content, isMandatory }) => ({ group, content: content.trim(), isMandatory })),
      inspectionPoints: inspectionPoints.map((point) => ({
        name: point.name.trim(),
        timing: point.timing,
        criteria: point.criteria.map((criterion) => ({
          content: criterion.content.trim(),
          ...(criterion.methodTolerance.trim() ? { methodTolerance: criterion.methodTolerance.trim() } : {}),
        })),
      })),
    };
  }

  function validateDraft(): boolean {
    if (inspectionPoints.some((point) => !point.name.trim())) {
      setMessage({ text: 'Nhập tên cho mọi mốc kiểm trước khi lưu.', kind: 'error' });
      return false;
    }
    if (inspectionPoints.some((point) => point.criteria.length === 0 || point.criteria.some((criterion) => !criterion.content.trim()))) {
      setMessage({ text: 'Mỗi mốc kiểm cần ít nhất một tiêu chí có nội dung.', kind: 'error' });
      return false;
    }
    if (checklistItems.some((item) => !item.content.trim())) {
      setMessage({ text: 'Nhập nội dung cho mọi mục checklist trước khi lưu.', kind: 'error' });
      return false;
    }
    return true;
  }

  async function createCatalogDraft(fromEffective: boolean) {
    setMessage(null);
    try {
      const created = await createDraft.mutateAsync({
        workTypeId,
        ...(fromEffective && currentEffectiveVersion ? { fromVersionId: currentEffectiveVersion.id } : {}),
      }) as { id: number };
      setSelectedVersionId(String(created.id));
      setMessage({ text: fromEffective ? 'Đã tạo bản Nháp từ phiên bản Hiệu lực.' : 'Đã tạo bản Nháp mới.', kind: 'success' });
    } catch (error) {
      showError(error, 'Không thể tạo bản Nháp danh mục.');
    }
  }

  async function saveCatalogDraft(showSuccess = true): Promise<boolean> {
    if (!validateDraft()) return false;
    await saveDraft.mutateAsync(draftInput());
    if (showSuccess) setMessage({ text: 'Đã lưu bản Nháp danh mục.', kind: 'success' });
    return true;
  }

  function requestSubmit() {
    setMessage(null);
    if (!inspectionPoints.some((point) => point.timing === 'AFTER')) {
      setMessage({ text: 'Bổ sung ít nhất một mốc kiểm sau thi công trước khi gửi đề xuất.', kind: 'error' });
      return;
    }
    if (!canSubmit || !validateDraft()) return;
    setConfirmAction('submit');
  }

  async function confirmActionNow(reason: string) {
    if (!confirmAction || !detail) return;
    setMessage(null);
    try {
      if (confirmAction === 'submit') {
        const saved = await saveCatalogDraft(false);
        if (!saved) {
          setConfirmAction(null);
          return;
        }
        await submitDraft.mutateAsync({ versionId: detail.id });
        setMessage({ text: 'Đã gửi đề xuất ban hành danh mục.', kind: 'success' });
      } else if (confirmAction === 'issue') {
        await issueDraft.mutateAsync({ versionId: detail.id });
        setMessage({ text: 'Đã ban hành danh mục chất lượng.', kind: 'success' });
      } else if (confirmAction === 'return') {
        await returnDraft.mutateAsync({ versionId: detail.id, reason });
        setMessage({ text: 'Đã trả danh mục về bản Nháp.', kind: 'success' });
      } else {
        await deleteDraft.mutateAsync({ versionId: detail.id });
        setSelectedVersionId('');
        setMessage({ text: 'Đã xóa bản Nháp danh mục.', kind: 'success' });
      }
      setConfirmAction(null);
    } catch (error) {
      showError(error, 'Không thể thực hiện thao tác danh mục.');
    }
  }

  const screenTitle = SCREEN?.name ?? 'Danh mục chất lượng';
  const allMutationError = [createDraft, saveDraft, deleteDraft, submitDraft, issueDraft, returnDraft]
    .find((mutation) => mutation.error)?.error;
  const versionOptions = versions.map((version) => ({
    value: String(version.id),
    label: `Phiên bản ${version.versionNo} · ${CATALOG_STATUS_LABEL[version.status]}`,
  }));
  const issueActionMessage = detail
    ? `Ban hành phiên bản ${detail.versionNo}? Phiên bản Hiệu lực trước đó sẽ chuyển sang Hết hiệu lực. Công việc tạo sau thời điểm ban hành sẽ dùng phiên bản này.`
    : '';
  const confirmTitle = confirmAction === 'submit'
    ? 'Gửi đề xuất ban hành'
    : confirmAction === 'issue'
      ? 'Ban hành danh mục'
      : confirmAction === 'return'
        ? 'Trả về bản Nháp'
        : 'Xóa bản Nháp';
  const confirmMessage = confirmAction === 'submit'
    ? 'Gửi danh mục này đến Quản lý dự án rà soát? Sau khi gửi, nội dung sẽ khóa cho đến khi danh mục được trả về.'
    : confirmAction === 'issue'
      ? issueActionMessage
      : confirmAction === 'return'
        ? 'Danh mục sẽ trở về trạng thái Nháp để QC chỉnh sửa. Nhập lý do cụ thể để QC xử lý.'
        : 'Xóa bản Nháp và toàn bộ nội dung checklist, mốc kiểm, tiêu chí của phiên bản này?';

  if (!Number.isInteger(projectId) || projectId < 1 || !Number.isInteger(workTypeId) || workTypeId < 1) {
    return <View style={styles.page}><Text accessibilityRole="alert" style={styles.error}>Mã dự án hoặc Loại công việc không hợp lệ.</Text></View>;
  }
  if (!canView) {
    return <View style={styles.page}><Text accessibilityRole="alert" style={styles.error}>Bạn không có quyền xem danh mục chất lượng của dự án này.</Text></View>;
  }
  if (workTypesQuery.isLoading || versionsQuery.isLoading) {
    return <View style={styles.page}><Text style={styles.muted}>Đang tải danh mục chất lượng…</Text></View>;
  }
  if (workTypesQuery.error || versionsQuery.error || !parsedWorkTypes.success || !parsedVersions.success) {
    const error = workTypesQuery.error ?? versionsQuery.error;
    return <View style={styles.page}><Text accessibilityRole="alert" style={styles.error}>{error instanceof Error ? error.message : 'Không tải được dữ liệu danh mục chất lượng.'}</Text></View>;
  }
  if (!workType) {
    return <View style={styles.page}><Text accessibilityRole="alert" style={styles.error}>Không tìm thấy Loại công việc trong dự án.</Text></View>;
  }

  const isDraftLoading = selectedVersionId !== '' && detailQuery.isLoading;
  const detailError = detailQuery.error ?? (detailQuery.data !== undefined && !parsedDetail.success ? new Error('Dữ liệu phiên bản danh mục không đúng định dạng.') : null);
  const canIssue = Boolean(isManager && !isClosed && detail?.status === 'PENDING');
  const canReturn = canIssue;
  const canDelete = Boolean(isEditing && detail);

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.page}>
      <View style={[styles.heading, isNarrow && styles.headingNarrow]}>
        <View style={styles.titleBlock}>
          <Pressable accessibilityRole="link" onPress={() => router.push(`/web/p/${projectId}/work-types` as never)}>
            <Text style={styles.breadcrumb}>‹ Loại công việc</Text>
          </Pressable>
          <Text style={styles.title}>{screenTitle}</Text>
          <Text style={styles.subtitle}>{workType.code} · {workType.name}</Text>
        </View>
        <View style={[styles.headingActions, isNarrow && styles.headingActionsNarrow]}>
          {canCreateDraft ? (
            <>
              <Button size="compact" kind="secondary" label="Tạo bản Nháp" disabled={saving} onPress={() => void createCatalogDraft(false)} />
              {currentEffectiveVersion ? (
                <Button size="compact" label="Tạo từ phiên bản Hiệu lực" disabled={saving} onPress={() => void createCatalogDraft(true)} />
              ) : null}
            </>
          ) : null}
        </View>
      </View>

      {isClosed ? <Text style={styles.readOnlyNotice}>Dự án đã kết thúc; danh mục chỉ còn để xem và tra cứu.</Text> : null}
      {message ? <Text accessibilityRole={message.kind === 'error' ? 'alert' : 'text'} style={message.kind === 'error' ? styles.error : styles.success}>{message.text}</Text> : null}
      {!message && allMutationError ? <Text accessibilityRole="alert" style={styles.error}>{allMutationError instanceof Error ? allMutationError.message : 'Không thể cập nhật danh mục.'}</Text> : null}

      {versions.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.sectionTitle}>Chưa có phiên bản danh mục</Text>
          <Text style={styles.muted}>{isQc ? 'Tạo một bản Nháp mới hoặc bắt đầu từ nội dung của phiên bản Hiệu lực.' : 'QC chưa tạo danh mục chất lượng cho Loại công việc này.'}</Text>
        </View>
      ) : (
        <>
          <View style={[styles.versionToolbar, isNarrow && styles.versionToolbarNarrow]}>
            <View style={styles.versionSelect}>
              <SelectField
                label="Phiên bản danh mục"
                value={selectedVersionId}
                options={versionOptions}
                onChange={(value) => {
                  setSelectedVersionId(value);
                  setMessage(null);
                }}
                placeholder="Chọn phiên bản"
                style={styles.webInput}
              />
            </View>
            {selectedVersion ? <StatusChip label={CATALOG_STATUS_LABEL[selectedVersion.status]} colorName={statusColor(selectedVersion.status)} textStyle={styles.chipText} /> : null}
            {displayedChangeNote ? <Text style={styles.toolbarNote}>{displayedChangeNote}</Text> : null}
          </View>

          {isDraftLoading ? <Text style={styles.muted}>Đang tải nội dung phiên bản…</Text> : null}
          {detailError ? <Text accessibilityRole="alert" style={styles.error}>{detailError instanceof Error ? detailError.message : 'Không tải được nội dung phiên bản.'}</Text> : null}

          {detail ? (
            <View style={[styles.mainLayout, isNarrow && styles.mainLayoutNarrow]}>
              <View style={styles.editorColumn}>
                {displayedReturnReason ? (
                  <View style={styles.returnNotice}>
                    <Text style={styles.returnTitle}>Lý do trả về</Text>
                    <Text style={styles.returnText}>{displayedReturnReason}</Text>
                  </View>
                ) : null}

                <View style={styles.card}>
                  <View style={styles.cardHeading}>
                    <View style={styles.cardHeadingCopy}>
                      <Text style={styles.sectionTitle}>Checklist điều kiện bắt đầu</Text>
                      <Text style={styles.muted}>Chia theo 6 nhóm; đánh dấu các mục bắt buộc.</Text>
                    </View>
                  </View>
                  <View style={[styles.groupGrid, isNarrow && styles.groupGridNarrow]}>
                    {CHECKLIST_GROUPS.map((group) => {
                      const items = checklistItems.filter((item) => item.group === group);
                      return (
                        <View key={group} style={[styles.groupCard, isNarrow && styles.groupCardNarrow]}>
                          <View style={[styles.groupHeading, isNarrow && styles.groupHeadingNarrow]}>
                            <Text style={styles.groupTitle}>{CHECKLIST_GROUP_LABEL[group]}</Text>
                            {isEditing ? (
                              <Pressable accessibilityRole="button" onPress={() => setChecklistItems((current) => [...current, { key: makeKey(), group, content: '', isMandatory: false }])}>
                                <Text style={styles.linkText}>+ Thêm mục</Text>
                              </Pressable>
                            ) : null}
                          </View>
                          {items.length === 0 ? <Text style={styles.emptyGroup}>Chưa có mục checklist.</Text> : null}
                          {items.map((item) => (
                            <View key={item.key} style={styles.checklistItem}>
                              <Field
                                label="Nội dung"
                                required={isEditing}
                                value={item.content}
                                editable={isEditing}
                                onChangeText={(content) => editChecklist(item.key, { content })}
                                maxLength={2000}
                                multiline
                                textAlignVertical="top"
                                style={styles.textArea}
                              />
                              <View style={styles.checklistItemFooter}>
                                <Pressable
                                  accessibilityRole="checkbox"
                                  accessibilityState={{ checked: item.isMandatory, disabled: !isEditing }}
                                  disabled={!isEditing}
                                  onPress={() => editChecklist(item.key, { isMandatory: !item.isMandatory })}
                                  style={styles.checkboxRow}
                                >
                                  <View style={[styles.checkbox, item.isMandatory && styles.checkboxChecked]}>
                                    {item.isMandatory ? <Text style={styles.checkmark}>✓</Text> : null}
                                  </View>
                                  <Text style={styles.checkboxLabel}>Bắt buộc</Text>
                                </Pressable>
                                {isEditing ? <Pressable accessibilityRole="button" onPress={() => setChecklistItems((current) => current.filter((candidate) => candidate.key !== item.key))}>
                                  <Text style={styles.removeText}>Xóa mục</Text>
                                </Pressable> : null}
                              </View>
                            </View>
                          ))}
                        </View>
                      );
                    })}
                  </View>
                </View>

                <View style={styles.card}>
                  <View style={styles.cardHeading}>
                    <View style={styles.cardHeadingCopy}>
                      <Text style={styles.sectionTitle}>Mốc kiểm tra và tiêu chí</Text>
                      <Text style={styles.muted}>Mỗi mốc cần ít nhất một tiêu chí; cần có ít nhất một mốc sau thi công để gửi đề xuất.</Text>
                    </View>
                    {isEditing ? <Button size="compact" kind="secondary" label="Thêm mốc kiểm" onPress={() => setInspectionPoints((points) => [...points, {
                      key: makeKey(),
                      name: '',
                      timing: 'AFTER',
                      criteria: [{ key: makeKey(), content: '', methodTolerance: '' }],
                    }])} /> : null}
                  </View>
                  {inspectionPoints.length === 0 ? <Text style={styles.emptyGroup}>Chưa có mốc kiểm.</Text> : null}
                  <View style={styles.pointsList}>
                    {inspectionPoints.map((point, pointIndex) => (
                      <View key={point.key} style={styles.pointCard}>
                        <View style={styles.pointHeading}>
                          <Text style={styles.pointTitle}>Mốc {pointIndex + 1}</Text>
                          {isEditing ? <Pressable accessibilityRole="button" onPress={() => setInspectionPoints((points) => points.filter((candidate) => candidate.key !== point.key))}>
                            <Text style={styles.removeText}>Xóa mốc</Text>
                          </Pressable> : null}
                        </View>
                        <View style={[styles.pointFields, isNarrow && styles.pointFieldsNarrow]}>
                          <View style={styles.pointName}>
                            <Field
                              label="Tên mốc kiểm"
                              required={isEditing}
                              value={point.name}
                              editable={isEditing}
                              onChangeText={(name) => editPoint(point.key, { name })}
                              maxLength={200}
                              style={styles.webInput}
                            />
                          </View>
                          <View style={styles.pointTiming}>
                            {isEditing ? (
                              <SelectField
                                label="Thời điểm"
                                value={point.timing}
                                options={timingOptions}
                                onChange={(timing) => editPoint(point.key, { timing: timing as PointTiming })}
                                style={styles.webInput}
                              />
                            ) : (
                              <Field label="Thời điểm" value={POINT_TIMING_LABEL[point.timing]} editable={false} style={styles.webInput} />
                            )}
                          </View>
                        </View>
                        <View style={styles.criteriaHeading}>
                          <Text style={styles.criteriaTitle}>Tiêu chí kiểm</Text>
                          {isEditing ? <Pressable accessibilityRole="button" onPress={() => editPoint(point.key, {
                            criteria: [...point.criteria, { key: makeKey(), content: '', methodTolerance: '' }],
                          })}>
                            <Text style={styles.linkText}>+ Thêm tiêu chí</Text>
                          </Pressable> : null}
                        </View>
                        {point.criteria.map((criterion, criterionIndex) => (
                          <View key={criterion.key} style={styles.criterionRow}>
                            <View style={styles.criterionContent}>
                              <Field
                                label={`Nội dung tiêu chí ${criterionIndex + 1}`}
                                required={isEditing}
                                value={criterion.content}
                                editable={isEditing}
                                onChangeText={(content) => editCriterion(point.key, criterion.key, { content })}
                                maxLength={2000}
                                multiline
                                textAlignVertical="top"
                                style={styles.textArea}
                              />
                            </View>
                            <View style={styles.criterionMethod}>
                              <Field
                                label="Cách kiểm hoặc dung sai"
                                value={criterion.methodTolerance}
                                editable={isEditing}
                                onChangeText={(methodTolerance) => editCriterion(point.key, criterion.key, { methodTolerance })}
                                maxLength={2000}
                                multiline
                                textAlignVertical="top"
                                style={styles.textArea}
                              />
                            </View>
                            {isEditing && point.criteria.length > 1 ? <Pressable accessibilityRole="button" onPress={() => editPoint(point.key, {
                              criteria: point.criteria.filter((candidate) => candidate.key !== criterion.key),
                            })} style={styles.removeCriterion}>
                              <Text style={styles.removeText}>Xóa</Text>
                            </Pressable> : null}
                          </View>
                        ))}
                      </View>
                    ))}
                  </View>
                </View>

                <View style={styles.card}>
                  <Text style={styles.sectionTitle}>Ghi chú thay đổi</Text>
                  <Field
                    label="Ghi chú"
                    value={changeNote}
                    editable={isEditing}
                    onChangeText={setChangeNote}
                    placeholder="Nêu nội dung thay đổi của phiên bản (nếu có)"
                    maxLength={4000}
                    multiline
                    textAlignVertical="top"
                    style={styles.textArea}
                  />
                </View>

                {!isEditing && detail.status === 'PENDING' ? (
                  <Text style={styles.readOnlyNotice}>Danh mục đang Chờ ban hành. Nội dung đã khóa trong thời gian Quản lý dự án rà soát.</Text>
                ) : null}
                {!isEditing && detail.status === 'SUPERSEDED' ? (
                  <Text style={styles.readOnlyNotice}>Phiên bản này đã Hết hiệu lực và được giữ để tra cứu.</Text>
                ) : null}
                {!isEditing && detail.status === 'EFFECTIVE' ? (
                  <Text style={styles.readOnlyNotice}>Đây là phiên bản Hiệu lực; Công việc mới sử dụng phiên bản này.</Text>
                ) : null}
              </View>

                <View style={[styles.historyColumn, isNarrow && styles.historyColumnNarrow]}>
                <View style={styles.card}>
                  <Text style={styles.sectionTitle}>Lịch sử phiên bản</Text>
                  <RetainedListTabs
                    value={versionView}
                    counts={versionViewCounts}
                    onChange={(next) => setVersionView(next)}
                    variant="wrap"
                  />
                  <View style={styles.historyList}>
                    {visibleVersions.map((version) => (
                      <Pressable
                        key={version.id}
                        accessibilityRole="button"
                        accessibilityState={{ selected: String(version.id) === selectedVersionId }}
                        onPress={() => {
                          setSelectedVersionId(String(version.id));
                          setMessage(null);
                        }}
                        style={[styles.historyRow, String(version.id) === selectedVersionId && styles.historyRowSelected]}
                      >
                        <View style={styles.historyRowHeading}>
                          <Text style={styles.historyVersion}>Phiên bản {version.versionNo}</Text>
                          <StatusChip label={CATALOG_STATUS_LABEL[version.status]} colorName={statusColor(version.status)} textStyle={styles.chipText} />
                        </View>
                        <Text style={styles.historyText}>Người soạn: {version.draftedByName}</Text>
                        {version.issuedByName ? <Text style={styles.historyText}>Người ban hành: {version.issuedByName}</Text> : null}
                        {version.issuedAt ? <Text style={styles.historyText}>Ngày ban hành: {displayDate(version.issuedAt)}</Text> : null}
                        {version.status === 'SUPERSEDED' && version.supersededAt ? (
                          <Text style={styles.historyText}>Ngày hết hiệu lực: {displayDate(version.supersededAt)}</Text>
                        ) : null}
                        <Text style={styles.historyText}>Số Công việc đang dùng: {version.taskCount}</Text>
                        {catalogNoteForDisplay(version.returnReason) ? <Text numberOfLines={3} style={styles.historyReturn}>Lý do trả về: {catalogNoteForDisplay(version.returnReason)}</Text> : null}
                      </Pressable>
                    ))}
                    {visibleVersions.length === 0 ? <Text style={styles.muted}>Không có phiên bản trong nhóm này.</Text> : null}
                  </View>
                </View>
                {displayedReturnReason ? (
                  <View style={styles.card}>
                    <Text style={styles.sectionTitle}>Ý kiến rà soát</Text>
                    <Text style={styles.historyText}>{displayedReturnReason}</Text>
                  </View>
                ) : null}
              </View>
            </View>
          ) : null}

          {detail && isEditing ? (
            <View style={[styles.footerActions, isNarrow && styles.footerActionsNarrow]}>
              <View style={styles.footerHint}>
                <Text style={styles.muted}>Lưu chỉ cập nhật bản Nháp. Gửi đề xuất sẽ khóa nội dung để Quản lý dự án rà soát.</Text>
              </View>
              <View style={styles.actionButtons}>
                <Button size="compact" kind="secondary" label="Xóa bản Nháp" disabled={saving} onPress={() => setConfirmAction('delete')} />
                <Button size="compact" kind="secondary" label="Lưu bản Nháp" disabled={saving} onPress={() => {
                  setMessage(null);
                  void saveCatalogDraft().catch((error: unknown) => showError(error, 'Không thể lưu bản Nháp danh mục.'));
                }} />
                <Button size="compact" label="Gửi đề xuất" disabled={saving} onPress={requestSubmit} />
              </View>
            </View>
          ) : null}
          {detail && canIssue ? (
            <View style={[styles.footerActions, isNarrow && styles.footerActionsNarrow]}>
              <Text style={styles.muted}>Kiểm tra lại danh sách điều kiện bắt đầu trước khi ban hành danh mục.</Text>
              <View style={styles.actionButtons}>
                <Button size="compact" kind="secondary" label="Trả về" disabled={saving} onPress={() => setConfirmAction('return')} />
                <Button size="compact" label="Ban hành" disabled={saving} onPress={() => setConfirmAction('issue')} />
              </View>
            </View>
          ) : null}
        </>
      )}

      <ConfirmDialog
        visible={confirmAction !== null}
        title={confirmTitle}
        message={confirmMessage}
        requireReason={confirmAction === 'return'}
        noteLabel={confirmAction === 'return' ? 'Lý do trả về *' : undefined}
        onCancel={() => setConfirmAction(null)}
        onConfirm={(reason) => void confirmActionNow(reason)}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, minWidth: 0, width: '100%' },
  page: { flexGrow: 1, minWidth: 0, width: '100%', gap: 16, backgroundColor: color.bg, paddingBottom: 32 },
  heading: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 20 },
  headingNarrow: { alignItems: 'flex-start', flexDirection: 'column' },
  titleBlock: { minWidth: 0, maxWidth: '100%', gap: 4 },
  breadcrumb: { color: color.primary, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  title: { color: color.text, fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '600' },
  subtitle: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  headingActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8 },
  headingActionsNarrow: { justifyContent: 'flex-start' },
  versionToolbar: { minWidth: 0, width: '100%', flexDirection: 'row', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12, paddingVertical: 12, paddingHorizontal: 16, borderWidth: 1, borderColor: color.border, borderRadius: 8, backgroundColor: color.bg },
  versionToolbarNarrow: { alignItems: 'stretch', flexDirection: 'column' },
  versionSelect: { width: '100%', maxWidth: 280, minWidth: 0 },
  toolbarNote: { flex: 1, minWidth: 0, paddingBottom: 8, color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  mainLayout: { width: '100%', minWidth: 0, flexDirection: 'row', alignItems: 'flex-start', gap: 16 },
  mainLayoutNarrow: { flexDirection: 'column' },
  editorColumn: { flex: 1, minWidth: 0, gap: 16 },
  historyColumn: { width: 280, flexShrink: 0, gap: 16 },
  historyColumnNarrow: { width: '100%', minWidth: 0 },
  card: { width: '100%', minWidth: 0, gap: 16, padding: 16, borderWidth: 1, borderColor: color.border, borderRadius: 8, backgroundColor: color.bg },
  cardHeading: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 },
  cardHeadingCopy: { flex: 1, minWidth: 0, gap: 4 },
  sectionTitle: { minWidth: 0, color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  chipText: { fontFamily: font.family },
  muted: { minWidth: 0, color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  success: { color: '#166534', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  error: { color: '#991B1B', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  readOnlyNotice: { padding: 12, borderRadius: 8, backgroundColor: '#F3F4F6', color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  returnNotice: { gap: 6, padding: 12, borderRadius: 8, borderWidth: 1, borderColor: '#F59E0B', backgroundColor: '#FFFBEB' },
  returnTitle: { color: '#92400E', fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  returnText: { minWidth: 0, color: '#78350F', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  groupGrid: { width: '100%', minWidth: 0, flexDirection: 'row', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 },
  groupGridNarrow: { flexDirection: 'column' },
  groupCard: { flexBasis: '48%', flexGrow: 1, minWidth: 260, gap: 10, padding: 12, borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 8 },
  groupCardNarrow: { width: '100%', minWidth: 0, flexBasis: 'auto' },
  groupHeading: { minHeight: 32, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
  groupHeadingNarrow: { alignItems: 'flex-start' },
  groupTitle: { flexShrink: 1, minWidth: 0, color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  emptyGroup: { paddingVertical: 4, color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  checklistItem: { gap: 8, paddingTop: 8, borderTopWidth: 1, borderColor: '#E5E7EB' },
  checklistItemFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  checkboxRow: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 8 },
  checkbox: { width: 18, height: 18, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: color.border, borderRadius: 4, backgroundColor: color.bg },
  checkboxChecked: { borderColor: color.primary, backgroundColor: color.primary },
  checkmark: { color: color.bg, fontSize: 12, lineHeight: 16, fontWeight: '700' },
  checkboxLabel: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  linkText: { color: color.primary, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  removeText: { color: '#991B1B', fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  pointsList: { gap: 12 },
  pointCard: { width: '100%', minWidth: 0, gap: 12, padding: 12, borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 8 },
  pointHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  pointTitle: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  pointFields: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  pointFieldsNarrow: { flexDirection: 'column' },
  pointName: { flex: 1, minWidth: 0 },
  pointTiming: { width: 300, maxWidth: '100%' },
  criteriaHeading: { minHeight: 32, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingTop: 4, borderTopWidth: 1, borderColor: '#E5E7EB' },
  criteriaTitle: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  criterionRow: { flexDirection: 'row', alignItems: 'flex-end', flexWrap: 'wrap', gap: 10 },
  criterionContent: { flex: 1.3, minWidth: 0, flexBasis: 240 },
  criterionMethod: { flex: 1, minWidth: 0, flexBasis: 220 },
  removeCriterion: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 4 },
  textArea: { width: '100%', minWidth: 0, maxWidth: '100%', minHeight: 64, height: 64, paddingTop: 8 },
  webInput: { width: '100%', minWidth: 0, maxWidth: '100%', minHeight: 36, height: 36 },
  footerActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 16, paddingTop: 12, borderTopWidth: 1, borderColor: color.border },
  footerActionsNarrow: { alignItems: 'flex-start', flexDirection: 'column' },
  footerHint: { flex: 1, minWidth: 0 },
  actionButtons: { minWidth: 0, maxWidth: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8 },
  historyList: { gap: 8, marginTop: 2 },
  historyRow: { gap: 6, padding: 10, borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 8, backgroundColor: color.bg },
  historyRowSelected: { borderColor: color.primary, backgroundColor: '#EFF6FF' },
  historyRowHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 },
  historyVersion: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  historyText: { minWidth: 0, color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 18 },
  historyReturn: { minWidth: 0, color: '#92400E', fontFamily: font.family, fontSize: 13, lineHeight: 18 },
  emptyCard: { gap: 10, padding: 24, borderWidth: 1, borderColor: color.border, borderRadius: 8, backgroundColor: color.bg },
});
