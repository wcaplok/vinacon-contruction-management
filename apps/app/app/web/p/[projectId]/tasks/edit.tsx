// MH-W14 Lập, sửa, nhân bản Công việc
import { useEffect, useMemo, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { SCREENS, TASK_STATUSES, TASK_STATUS_LABEL, TASK_UNITS, type TaskStatus } from '@vinacon/shared';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { z } from 'zod';
import { useCmd, useQ } from '../../../../../src/api/hooks';
import { ApiClientError } from '../../../../../src/api/client';
import { useSession } from '../../../../../src/session';
import { fmtDate } from '../../../../../src/format';
import { Button } from '../../../../../src/ui/Button';
import { ConfirmDialog } from '../../../../../src/ui/ConfirmDialog';
import { DateField } from '../../../../../src/ui/DateField';
import { Field } from '../../../../../src/ui/Field';
import { SelectField, type SelectOption } from '../../../../../src/ui/SelectField';
import { RejectDialog } from '../../../../../src/ui/RejectDialog';
import { color, font } from '../../../../../src/ui/theme';

const SCREEN = SCREENS.find((screen) => screen.code === 'MH-W14')!;
const unitOptions: SelectOption[] = TASK_UNITS.map((unit) => ({ value: unit, label: unit }));

const structureSchema = z.object({
  sections: z.array(z.object({
    id: z.number(),
    code: z.string(),
    name: z.string(),
    isActive: z.boolean(),
    areas: z.array(z.object({ id: z.number(), code: z.string(), name: z.string(), isActive: z.boolean() })),
  })),
});
const workTypesSchema = z.array(z.object({
  id: z.number(),
  code: z.string(),
  name: z.string(),
  effectiveVersionId: z.number().nullable(),
  effectiveVersionNo: z.number().nullable(),
}));
const taskSchema = z.object({
  id: z.number(),
  projectId: z.number(),
  areaId: z.number(),
  areaCode: z.string(),
  areaName: z.string(),
  sectionId: z.number(),
  workTypeId: z.number(),
  workTypeCode: z.string(),
  workTypeName: z.string(),
  catalogVersionNo: z.number(),
  code: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  plannedStartDate: z.string(),
  dueDate: z.string(),
  plannedQuantity: z.number().nullable(),
  unit: z.string().nullable(),
  technicalRequirements: z.string().nullable(),
  referenceDocuments: z.string().nullable(),
    status: z.enum(TASK_STATUSES),
  everAssigned: z.boolean(),
    predecessors: z.array(z.object({ id: z.number(), code: z.string(), name: z.string(), status: z.enum(TASK_STATUSES) })),
});
const predecessorOptionSchema = z.object({ id: z.number(), code: z.string(), name: z.string(), status: z.enum(TASK_STATUSES) });
const predecessorOptionsSchema = z.array(predecessorOptionSchema);
const predecessorTrackingSchema = z.object({ items: z.array(predecessorOptionSchema.extend({ sectionId: z.number(), areaId: z.number(), areaCode: z.string(), areaName: z.string() })), total: z.number() });
const cloneResultSchema = z.object({ ok: z.literal(true), data: z.object({ ids: z.array(z.number()) }) });
type PredecessorTrackingItem = z.infer<typeof predecessorTrackingSchema>['items'][number];
type PredecessorOption = z.infer<typeof predecessorOptionSchema> & Partial<Pick<PredecessorTrackingItem, 'sectionId' | 'areaId' | 'areaCode' | 'areaName'>>;

type FormValues = {
  sectionId: string;
  areaId: string;
  workTypeId: string;
  name: string;
  description: string;
  plannedStartDate: string;
  dueDate: string;
  plannedQuantity: string;
  unit: string;
  technicalRequirements: string;
  referenceDocuments: string;
};

const emptyForm: FormValues = {
  sectionId: '',
  areaId: '',
  workTypeId: '',
  name: '',
  description: '',
  plannedStartDate: '',
  dueDate: '',
  plannedQuantity: '',
  unit: '',
  technicalRequirements: '',
  referenceDocuments: '',
};

export default function TaskEditScreen() {
  const params = useLocalSearchParams<{ projectId: string; taskId?: string; mode?: string }>();
  const projectId = Number(params.projectId);
  const taskId = params.taskId ? Number(params.taskId) : null;
  const cloneMode = params.mode === 'clone' && taskId !== null;
  const predecessorMode = params.mode === 'predecessors' && taskId !== null;
  const { width } = useWindowDimensions();
  const narrow = width < 760;
  const { me } = useSession();
  const project = me?.projects.find((item) => item.id === projectId);
  const canCoordinate = Boolean(project?.roles.includes('COORDINATOR')) && me?.channel === 'WEB';
  const isActiveProject = project?.status === 'ACTIVE';
  const allowedAreaIds = useMemo(() => new Set(project?.areaIds ?? []), [project?.areaIds]);
  const [values, setValues] = useState<FormValues>(emptyForm);
  const [selectedAreaIds, setSelectedAreaIds] = useState<number[]>([]);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [rejectMessage, setRejectMessage] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [predecessorPickerOpen, setPredecessorPickerOpen] = useState(false);
  const [predecessorSearch, setPredecessorSearch] = useState('');
  const [predecessorSectionId, setPredecessorSectionId] = useState('');
  const [predecessorAreaId, setPredecessorAreaId] = useState('');
  const [selectedPredecessors, setSelectedPredecessors] = useState<PredecessorOption[]>([]);

  const structureQuery = useQ('PROJECT_STRUCTURE', { projectId }, { enabled: projectId > 0 && canCoordinate });
  const workTypesQuery = useQ('WORK_TYPES', { projectId, onlyUsable: true }, { enabled: projectId > 0 && canCoordinate });
  const taskQuery = useQ('TASK', { taskId: taskId ?? 0 }, { enabled: taskId !== null && canCoordinate });
  const predecessorTrackingQuery = useQ('TASK_TRACKING', {
    projectId,
    page: 1,
    pageSize: 200,
    myAreasOnly: false,
    ...(predecessorSearch ? { q: predecessorSearch } : {}),
  }, { enabled: predecessorPickerOpen && canCoordinate });
  const predecessorOptionsQuery = useQ('TASK_PREDECESSOR_OPTIONS', {
    taskId: taskId ?? 0,
    ...(predecessorSearch ? { q: predecessorSearch } : {}),
  }, { enabled: predecessorPickerOpen && taskId !== null && canCoordinate });
  const createTask = useCmd('TASK_CREATE', { invalidate: ['TASK', 'TASK_TRACKING'] });
  const updateTask = useCmd('TASK_UPDATE_DRAFT', { invalidate: ['TASK', 'TASK_TRACKING'] });
  const deleteTask = useCmd('TASK_DELETE', { invalidate: ['TASK', 'TASK_TRACKING'] });
  const cloneTask = useCmd('TASK_CLONE', { invalidate: ['TASK', 'TASK_TRACKING'] });
  const setPredecessors = useCmd('TASK_SET_PREDECESSORS', { invalidate: ['TASK', 'TASK_TRACKING'] });

  const parsedStructure = structureSchema.safeParse(structureQuery.data);
  const parsedWorkTypes = workTypesSchema.safeParse(workTypesQuery.data);
  const parsedTask = taskSchema.safeParse(taskQuery.data);
  const structure = parsedStructure.success ? parsedStructure.data : { sections: [] };
  const workTypes = parsedWorkTypes.success ? parsedWorkTypes.data : [];
  const task = parsedTask.success ? parsedTask.data : null;

  useEffect(() => {
    if (!task) return;
    setValues({
      sectionId: String(task.sectionId),
      areaId: String(task.areaId),
      workTypeId: String(task.workTypeId),
      name: task.name,
      description: task.description ?? '',
      plannedStartDate: task.plannedStartDate,
      dueDate: task.dueDate,
      plannedQuantity: task.plannedQuantity === null ? '' : String(task.plannedQuantity).replace('.', ','),
      unit: task.unit ?? '',
      technicalRequirements: task.technicalRequirements ?? '',
      referenceDocuments: task.referenceDocuments ?? '',
    });
    setSelectedPredecessors(task.predecessors);
  }, [taskQuery.data]);

  const eligibleSections = structure.sections.filter((section) => section.isActive && section.areas.some((area) => area.isActive && allowedAreaIds.has(area.id)));
  const selectedSection = structure.sections.find((section) => String(section.id) === values.sectionId);
  const areaOptions: SelectOption[] = selectedSection?.areas
    .filter((area) => area.isActive && allowedAreaIds.has(area.id))
    .map((area) => ({ value: String(area.id), label: `${area.code} ${area.name}` })) ?? [];
  const sectionOptions: SelectOption[] = eligibleSections.map((section) => ({ value: String(section.id), label: `${section.code} ${section.name}` }));
  const workTypeOptions: SelectOption[] = workTypes.map((workType) => ({
    value: String(workType.id),
    label: `${workType.code} ${workType.name}${workType.effectiveVersionNo === null ? '' : ` · Danh mục v${workType.effectiveVersionNo}`}`,
  }));
  const destinationAreas = structure.sections.flatMap((section) => section.isActive
    ? section.areas.filter((area) => area.isActive && allowedAreaIds.has(area.id) && area.id !== task?.areaId).map((area) => ({ ...area, sectionCode: section.code, sectionName: section.name }))
    : []);
  const isDraftEditable = task !== null && task.status === 'UNASSIGNED' && !task.everAssigned;
  const canEditPredecessors = taskId === null || (task !== null && ['UNASSIGNED', 'AWAITING_ACCEPTANCE', 'ACCEPTED'].includes(task.status));
  const canCreate = !taskId && isActiveProject;
  const canSave = canCoordinate && isActiveProject && (taskId ? (predecessorMode ? canEditPredecessors : isDraftEditable) : canCreate) && !cloneMode;
  const pageTitle = cloneMode ? 'Nhân bản Công việc' : predecessorMode && task ? `Khai báo việc tiền nhiệm · ${task.code}` : taskId && task ? `Sửa Công việc ${task.code}` : SCREEN.name;
  const busy = createTask.isPending || updateTask.isPending || deleteTask.isPending || cloneTask.isPending || setPredecessors.isPending;
  const trackingOptions = predecessorTrackingSchema.safeParse(predecessorTrackingQuery.data);
  const savedOptions = predecessorOptionsSchema.safeParse(predecessorOptionsQuery.data);
  const trackingRows = trackingOptions.success ? trackingOptions.data.items : [];
  const trackingById = new Map(trackingRows.map((item) => [item.id, item]));
  const predecessorRows: PredecessorOption[] = taskId !== null && savedOptions.success
    ? savedOptions.data.map((option) => ({ ...option, ...trackingById.get(option.id) }))
    : trackingRows;
  const predecessorOptions = predecessorRows.filter((option) => option.status !== 'CANCELLED' && option.id !== taskId
    && (!predecessorSectionId || option.sectionId === Number(predecessorSectionId))
    && (!predecessorAreaId || option.areaId === Number(predecessorAreaId)));
  const predecessorSectionOptions: SelectOption[] = structure.sections.filter((section) => section.isActive).map((section) => ({ value: String(section.id), label: `${section.code} ${section.name}` }));
  const predecessorAreaOptions: SelectOption[] = (structure.sections.find((section) => String(section.id) === predecessorSectionId)?.areas ?? [])
    .filter((area) => area.isActive)
    .map((area) => ({ value: String(area.id), label: `${area.code} ${area.name}` }));

  function updateValue(key: keyof FormValues, value: string) {
    setValues((current) => ({ ...current, [key]: value }));
    setFieldErrors((current) => ({ ...current, [key]: '' }));
    setMessage(null);
  }

  function goBack() {
    router.replace(`/web/p/${projectId}/tasks` as never);
  }

  function togglePredecessor(option: PredecessorOption) {
    setSelectedPredecessors((current) => current.some((item) => item.id === option.id)
      ? current.filter((item) => item.id !== option.id)
      : [...current, option]);
  }

  function validate(): boolean {
    const errors: Record<string, string> = {};
    if (!values.sectionId) errors.sectionId = 'Chọn Hạng mục.';
    if (!values.areaId) errors.areaId = 'Chọn Khu vực.';
    if (!values.workTypeId) errors.workTypeId = 'Chọn Loại công việc có danh mục Hiệu lực.';
    if (!values.name.trim()) errors.name = 'Nhập tên Công việc.';
    if (!values.plannedStartDate) errors.plannedStartDate = 'Chọn ngày bắt đầu.';
    if (!values.dueDate) errors.dueDate = 'Chọn hạn.';
    if (values.plannedStartDate && values.dueDate && values.dueDate < values.plannedStartDate) errors.dueDate = 'Hạn phải từ ngày bắt đầu trở đi.';
    const quantityText = values.plannedQuantity.trim();
    const validQuantityText = /^\d+(?:,\d{1,2})?$/.test(quantityText);
    const quantity = quantityText && validQuantityText ? Number(quantityText.replace(',', '.')) : null;
    if (quantityText && !validQuantityText) errors.plannedQuantity = 'Dùng dấu phẩy cho phần thập phân, tối đa hai chữ số.';
    else if (quantityText && (quantity === null || !Number.isFinite(quantity) || quantity <= 0)) errors.plannedQuantity = 'Khối lượng dự kiến phải lớn hơn 0.';
    if (quantityText && !values.unit) errors.unit = 'Chọn đơn vị khi đã nhập khối lượng dự kiến.';
    if (!quantityText && values.unit) errors.unit = 'Chỉ chọn đơn vị khi có khối lượng dự kiến.';
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function save() {
    if (!predecessorMode && !validate()) return;
    setMessage(null);
    try {
      const quantity = values.plannedQuantity.trim() ? Number(values.plannedQuantity.trim().replace(',', '.')) : undefined;
      if (taskId) {
        if (!predecessorMode) {
          await updateTask.mutateAsync({
            taskId,
            areaId: Number(values.areaId),
            workTypeId: Number(values.workTypeId),
            name: values.name.trim(),
            description: values.description,
            plannedStartDate: values.plannedStartDate,
            dueDate: values.dueDate,
            ...(quantity === undefined ? {} : { plannedQuantity: quantity }),
            unit: values.unit,
            technicalRequirements: values.technicalRequirements,
            referenceDocuments: values.referenceDocuments,
          });
        }
        await setPredecessors.mutateAsync({ taskId, predecessorIds: selectedPredecessors.map((item) => item.id) });
        router.replace(`/web/p/${projectId}/tasks` as never);
      } else {
        await createTask.mutateAsync({
          projectId,
          areaId: Number(values.areaId),
          workTypeId: Number(values.workTypeId),
          name: values.name.trim(),
          description: values.description,
          plannedStartDate: values.plannedStartDate,
          dueDate: values.dueDate,
          ...(quantity === undefined ? {} : { plannedQuantity: quantity }),
          unit: values.unit,
          technicalRequirements: values.technicalRequirements,
          referenceDocuments: values.referenceDocuments,
          predecessorIds: selectedPredecessors.map((item) => item.id),
        });
        router.replace(`/web/p/${projectId}/tasks` as never);
      }
    } catch (error) {
      if (error instanceof ApiClientError) {
        const errorCode: string = error.body.error.code;
        if (error.body.error.rule === 'FR-17' || errorCode === 'DEPENDENCY_CYCLE') {
          setRejectMessage(error.body.error.message);
        } else {
          setMessage(error.message);
        }
      } else {
        setMessage(error instanceof Error ? error.message : 'Không thể lưu Công việc.');
      }
    }
  }

  async function removeTask() {
    if (!taskId) return;
    try {
      await deleteTask.mutateAsync({ taskId });
      setConfirmDelete(false);
      router.replace(`/web/p/${projectId}/tasks` as never);
    } catch (error) {
      setConfirmDelete(false);
      setMessage(error instanceof Error ? error.message : 'Không thể xóa Công việc.');
    }
  }

  async function clone() {
    if (!taskId || selectedAreaIds.length === 0) return;
    try {
      const result = cloneResultSchema.parse(await cloneTask.mutateAsync({ taskId, areaIds: selectedAreaIds }));
      if (result.data.ids.length > 0) router.replace(`/web/p/${projectId}/tasks` as never);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Không thể nhân bản Công việc.');
    }
  }

  function toggleArea(areaId: number) {
    setSelectedAreaIds((current) => current.includes(areaId) ? current.filter((id) => id !== areaId) : [...current, areaId]);
  }

  if (!canCoordinate) return <View style={styles.page}><Text accessibilityRole="alert" style={styles.error}>Màn hình này dành cho Điều phối viên trên Web.</Text></View>;
  if (structureQuery.isLoading || workTypesQuery.isLoading || (taskId && taskQuery.isLoading)) return <View style={styles.page}><Text style={styles.muted}>Đang tải dữ liệu Công việc…</Text></View>;
  if (taskId && (taskQuery.error || !task)) return <View style={styles.page}><Text accessibilityRole="alert" style={styles.error}>{taskQuery.error instanceof Error ? taskQuery.error.message : 'Không tải được Công việc trong phạm vi phụ trách.'}</Text></View>;
  if (structureQuery.error || workTypesQuery.error || !parsedStructure.success || !parsedWorkTypes.success) {
    const error = structureQuery.error ?? workTypesQuery.error;
    return <View style={styles.page}><Text accessibilityRole="alert" style={styles.error}>{error instanceof Error ? error.message : 'Không tải được dữ liệu biểu mẫu Công việc.'}</Text></View>;
  }
  if (!taskId && !canCreate) return <View style={styles.page}><Text style={styles.notice}>Chỉ lập Công việc khi dự án Đang thực hiện.</Text><Button kind="secondary" size="compact" label="Quay lại" onPress={goBack} /></View>;
  if (taskId && cloneMode && !isActiveProject) return <View style={styles.page}><Text style={styles.notice}>Chỉ nhân bản Công việc khi dự án Đang thực hiện.</Text><Button kind="secondary" size="compact" label="Quay lại" onPress={goBack} /></View>;
  if (taskId && !cloneMode && predecessorMode && task && !canEditPredecessors) {
    return (
      <View style={styles.page}>
        <Text style={styles.title}>{`Khai báo việc tiền nhiệm · ${task.code}`}</Text>
        <Text style={styles.notice}>Chỉ thêm, bớt việc tiền nhiệm khi Công việc chưa Đang thực hiện.</Text>
        <Button kind="secondary" size="compact" label="Quay lại" onPress={goBack} />
      </View>
    );
  }
  if (taskId && !cloneMode && !predecessorMode && task && !isDraftEditable) {
    return (
      <View style={styles.page}>
        <Text style={styles.title}>{`Sửa Công việc ${task.code}`}</Text>
        <Text style={styles.notice}>Chỉ sửa trực tiếp khi Công việc chưa phân tổ và chưa từng giao. Công việc đã giao không thể sửa tại đây; hãy dùng chức năng điều chỉnh Công việc.</Text>
        <Button kind="secondary" size="compact" label="Quay lại" onPress={goBack} />
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={[styles.heading, narrow && styles.headingNarrow]}>
        <Text style={styles.title}>{pageTitle}</Text>
        {task && !cloneMode && !predecessorMode && isDraftEditable && isActiveProject ? <Button size="compact" kind="secondary" label="Xóa" onPress={() => setConfirmDelete(true)} /> : null}
      </View>

      {message ? <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text> : null}
      {!isActiveProject ? <Text style={styles.notice}>Dự án chưa ở trạng thái Đang thực hiện; không thể lưu thay đổi Công việc.</Text> : null}

      {cloneMode && task ? (
        <View style={[styles.card, narrow && styles.cardNarrow]}>
          <Field label="Công việc nguồn" value={`${task.code} ${task.name} · ${task.workTypeCode} · ${task.plannedQuantity === null ? 'Không có khối lượng' : `${task.plannedQuantity.toString().replace('.', ',')} ${task.unit ?? ''}`}`} editable={false} style={styles.lockedInput} />
          <View style={styles.group}>
            <Text style={styles.label}>Khu vực đích * (chọn được nhiều)</Text>
            <View style={styles.areaChoices}>
              {destinationAreas.map((area) => {
                const selected = selectedAreaIds.includes(area.id);
                return (
                  <Pressable key={area.id} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => toggleArea(area.id)} style={[styles.areaChoice, selected && styles.areaChoiceSelected]}>
                    <Text style={[styles.areaChoiceText, selected && styles.areaChoiceTextSelected]}>{area.code} {area.name} · {area.sectionCode} {area.sectionName}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
          {task ? <Text style={styles.helperText}>Chỉ liệt kê khu vực đang dùng thuộc phạm vi phụ trách. Sao chép Loại công việc, nội dung, khối lượng, yêu cầu kỹ thuật và tài liệu; không sao chép Tổ, việc tiền nhiệm, trạng thái hoặc lịch sử. Mỗi bản sao là Công việc Chưa phân tổ.</Text> : null}
          <View style={styles.actions}>
            <Button kind="secondary" size="compact" label="Quay lại" onPress={goBack} />
            <Button size="compact" label="Nhân bản" disabled={selectedAreaIds.length === 0 || busy} onPress={() => void clone()} />
          </View>
        </View>
      ) : (
        <View style={[styles.card, narrow && styles.cardNarrow]}>
          <View style={[styles.row, narrow && styles.rowNarrow]}>
            <Field label="Mã Công việc" value={task?.code ?? 'Hệ thống cấp khi lưu'} editable={false} style={styles.lockedInput} />
            <View style={styles.codeSpacer} />
          </View>
          <View style={[styles.row, narrow && styles.rowNarrow]}>
            {predecessorMode
              ? <Field label="Hạng mục" required value={sectionOptions.find((option) => option.value === values.sectionId)?.label ?? ''} editable={false} style={[styles.compactInput, styles.lockedInput]} />
              : <SelectField label="Hạng mục" required value={values.sectionId} options={sectionOptions} error={fieldErrors.sectionId} onChange={(value) => { updateValue('sectionId', value); updateValue('areaId', ''); }} style={styles.compactControl} />}
            {predecessorMode
              ? <Field label="Khu vực" required value={areaOptions.find((option) => option.value === values.areaId)?.label ?? ''} editable={false} style={[styles.compactInput, styles.lockedInput]} />
              : <SelectField label="Khu vực" required value={values.areaId} options={areaOptions} error={fieldErrors.areaId} onChange={(value) => updateValue('areaId', value)} style={styles.compactControl} />}
          </View>
          <View style={[styles.row, narrow && styles.rowNarrow]}>
            {predecessorMode
              ? <Field label="Loại công việc" required value={workTypeOptions.find((option) => option.value === values.workTypeId)?.label ?? ''} editable={false} style={[styles.compactInput, styles.lockedInput]} />
              : <SelectField label="Loại công việc" required value={values.workTypeId} options={workTypeOptions} error={fieldErrors.workTypeId} onChange={(value) => updateValue('workTypeId', value)} style={styles.compactControl} />}
            <Field label="Tên Công việc" required value={values.name} editable={!predecessorMode} onChangeText={(value) => updateValue('name', value)} error={fieldErrors.name} maxLength={200} style={[styles.compactInput, predecessorMode && styles.lockedInput]} />
          </View>
          <View style={[styles.row, narrow && styles.rowNarrow]}>
            {predecessorMode
              ? <Field label="Ngày bắt đầu" required value={values.plannedStartDate ? fmtDate(values.plannedStartDate) : ''} editable={false} style={[styles.compactInput, styles.lockedInput]} />
              : <DateField label="Ngày bắt đầu" required value={values.plannedStartDate} onChangeText={(value) => updateValue('plannedStartDate', value)} error={fieldErrors.plannedStartDate} size="compact" style={styles.dateControl} />}
            {predecessorMode
              ? <Field label="Hạn" required value={values.dueDate ? fmtDate(values.dueDate) : ''} editable={false} style={[styles.compactInput, styles.lockedInput]} />
              : <DateField label="Hạn" required value={values.dueDate} onChangeText={(value) => updateValue('dueDate', value)} error={fieldErrors.dueDate} size="compact" style={styles.dateControl} />}
          </View>
          <View style={[styles.row, narrow && styles.rowNarrow]}>
            <Field label="Khối lượng dự kiến" value={values.plannedQuantity} editable={!predecessorMode} onChangeText={(value) => updateValue('plannedQuantity', value)} error={fieldErrors.plannedQuantity} keyboardType="decimal-pad" placeholder="Ví dụ: 4,2" style={[styles.compactInput, predecessorMode && styles.lockedInput]} />
            <SelectField label="Đơn vị" required={Boolean(values.plannedQuantity.trim())} value={values.unit} options={unitOptions} disabled={predecessorMode} onChange={(value) => updateValue('unit', value)} error={fieldErrors.unit} style={styles.compactControl} />
          </View>
          <View style={[styles.row, narrow && styles.rowNarrow]}>
            <Field label="Nội dung" value={values.description} editable={!predecessorMode} onChangeText={(value) => updateValue('description', value)} multiline numberOfLines={3} maxLength={4000} style={[styles.textArea, predecessorMode && styles.lockedInput]} />
            <Field label="Yêu cầu kỹ thuật" value={values.technicalRequirements} editable={!predecessorMode} onChangeText={(value) => updateValue('technicalRequirements', value)} multiline numberOfLines={3} maxLength={4000} style={[styles.textArea, predecessorMode && styles.lockedInput]} />
          </View>
          <View style={[styles.row, narrow && styles.rowNarrow]}>
            <Field label="Bản vẽ, tài liệu tham chiếu (số hiệu, phiên bản)" value={values.referenceDocuments} editable={!predecessorMode} onChangeText={(value) => updateValue('referenceDocuments', value)} maxLength={4000} style={[styles.compactInput, predecessorMode && styles.lockedInput]} />
            <View style={styles.group}>
              <Text style={styles.label}>Việc tiền nhiệm</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Chọn việc tiền nhiệm" disabled={!canEditPredecessors} onPress={() => { setPredecessorPickerOpen(true); setPredecessorSearch(''); setPredecessorSectionId(''); setPredecessorAreaId(''); }} style={[styles.readonlyControl, !canEditPredecessors && styles.lockedInput]}>
                <Text numberOfLines={1} style={styles.controlText}>{selectedPredecessors.map((item) => `${item.code} ${item.name}`).join(', ') || 'Chưa chọn'}</Text>
                {canEditPredecessors ? <Text style={styles.arrow}>▾</Text> : null}
              </Pressable>
              {selectedPredecessors.map((item) => (
                <View key={item.id} style={[styles.selectedPredecessor, item.status === 'CANCELLED' && styles.predecessorOptionCancelled]}>
                  <View style={styles.selectedPredecessorText}>
                    <Text style={styles.predecessorText}>{item.code} · {item.name}</Text>
                    <Text style={[styles.predecessorStatus, item.status === 'CANCELLED' && styles.cancelledNotice]}>
                      {item.status === 'CANCELLED' ? 'Đã hủy – cần khai báo lại' : TASK_STATUS_LABEL[item.status]}
                    </Text>
                  </View>
                  {canEditPredecessors ? <Pressable accessibilityRole="button" accessibilityLabel={`Bỏ việc tiền nhiệm ${item.code}`} onPress={() => togglePredecessor(item)}><Text style={styles.removePredecessor}>Bỏ</Text></Pressable> : null}
                </View>
              ))}
            </View>
          </View>
          {predecessorMode
            ? <Text style={styles.helperText}>Thông tin chung chỉ xem. Việc tiền nhiệm chưa Hoàn tất vẫn có thể giao cho Tổ; điều kiện được kiểm tra khi Tổ trưởng Bắt đầu.</Text>
            : <Text style={styles.helperText}>Chọn hạng mục trước; Khu vực chỉ liệt kê khu vực đang dùng thuộc phạm vi phụ trách. Loại công việc chỉ có loại đang dùng, đã có danh mục Hiệu lực.</Text>}
          {task && !isDraftEditable && !predecessorMode ? <Text style={styles.notice}>Chỉ sửa trực tiếp khi Công việc chưa phân tổ và chưa từng giao. Công việc đã giao không thể sửa tại đây; hãy dùng chức năng điều chỉnh Công việc.</Text> : null}
          {task && !predecessorMode ? <Pressable accessibilityRole="link" onPress={() => router.push(`/web/p/${projectId}/tasks/edit?taskId=${task.id}&mode=clone` as never)}><Text style={styles.linkText}>Nhân bản Công việc sang khu vực khác</Text></Pressable> : null}
          <View style={styles.actions}>
            <Button kind="secondary" size="compact" label="Quay lại" onPress={goBack} />
            <Button size="compact" label="Lưu" disabled={!canSave || busy} onPress={() => void save()} />
          </View>
        </View>
      )}

      <ConfirmDialog
        visible={confirmDelete}
        title={`Xóa Công việc ${task?.code ?? ''}?`}
        message="Chỉ xóa được Công việc Chưa phân tổ chưa từng giao. Công việc đã từng giao sẽ được giữ nguyên."
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => void removeTask()}
      />
      <RejectDialog visible={rejectMessage !== null} title="Không thể lưu việc tiền nhiệm" message={rejectMessage ?? ''} onClose={() => setRejectMessage(null)} />

      <Modal transparent visible={predecessorPickerOpen} animationType="fade" onRequestClose={() => setPredecessorPickerOpen(false)}>
        <View style={styles.modalOverlay}>
          <Pressable accessibilityRole="button" accessibilityLabel="Đóng chọn việc tiền nhiệm" onPress={() => setPredecessorPickerOpen(false)} style={styles.modalBackdrop} />
          <View style={[styles.predecessorDialog, narrow && styles.predecessorDialogNarrow]}>
            <Text style={styles.dialogTitle}>Chọn việc tiền nhiệm</Text>
            <TextInput
              accessibilityLabel="Tìm Công việc tiền nhiệm"
              value={predecessorSearch}
              onChangeText={setPredecessorSearch}
              placeholder="Tìm theo mã hoặc tên Công việc"
              style={styles.searchInput}
            />
            {predecessorTrackingQuery.error || predecessorOptionsQuery.error ? (
              <Text accessibilityRole="alert" style={styles.error}>Không tải được danh sách Công việc tiền nhiệm.</Text>
            ) : null}
            <View style={[styles.predecessorFilters, narrow && styles.predecessorFiltersNarrow]}>
              <SelectField label="Hạng mục" value={predecessorSectionId} options={predecessorSectionOptions} placeholder="Tất cả hạng mục" onChange={(value) => { setPredecessorSectionId(value); setPredecessorAreaId(''); }} style={styles.predecessorFilter} />
              <SelectField label="Khu vực" value={predecessorAreaId} options={predecessorAreaOptions} placeholder="Tất cả khu vực" onChange={setPredecessorAreaId} style={styles.predecessorFilter} />
            </View>
            {predecessorTrackingQuery.isLoading || predecessorOptionsQuery.isLoading ? <Text style={styles.muted}>Đang tải danh sách…</Text> : null}
            <ScrollView style={styles.predecessorList} contentContainerStyle={styles.predecessorListContent}>
              {selectedPredecessors.filter((selected) => !predecessorOptions.some((option) => option.id === selected.id)).map((option) => (
                <Pressable key={option.id} accessibilityRole="checkbox" accessibilityState={{ checked: true }} onPress={() => togglePredecessor(option)} style={[styles.predecessorOption, narrow && styles.predecessorOptionNarrow, option.status === 'CANCELLED' && styles.predecessorOptionCancelled]}>
                  <Text style={styles.checkboxMark}>✓</Text>
                  <View style={styles.predecessorChoiceText}>
                    <Text style={styles.predecessorText}>{option.code} · {option.name}</Text>
                    <Text style={[styles.predecessorStatus, option.status === 'CANCELLED' && styles.cancelledNotice]}>
                      {option.status === 'CANCELLED' ? 'Đã hủy – cần khai báo lại' : TASK_STATUS_LABEL[option.status]}
                    </Text>
                  </View>
                </Pressable>
              ))}
              {predecessorOptions.map((option) => {
                const selected = selectedPredecessors.some((item) => item.id === option.id);
                return (
                  <Pressable key={option.id} accessibilityRole="checkbox" accessibilityState={{ checked: selected }} onPress={() => togglePredecessor(option)} style={[styles.predecessorOption, narrow && styles.predecessorOptionNarrow, selected && styles.predecessorOptionSelected]}>
                    <Text style={[styles.checkboxMark, !selected && styles.checkboxEmpty]}>{selected ? '✓' : ''}</Text>
                    <View style={styles.predecessorChoiceText}>
                      <Text style={styles.predecessorText}>{option.code} · {option.name}</Text>
                      {option.areaCode && option.areaName ? <Text style={styles.predecessorArea}>{option.areaCode} · {option.areaName}</Text> : null}
                    </View>
                    <Text style={styles.predecessorStatus}>{TASK_STATUS_LABEL[option.status as TaskStatus]}</Text>
                </Pressable>
                );
              })}
              {!predecessorTrackingQuery.isLoading && !predecessorOptionsQuery.isLoading && predecessorOptions.length === 0 && selectedPredecessors.length === 0
                ? <Text style={styles.muted}>Không có Công việc phù hợp.</Text>
                : null}
            </ScrollView>
            <View style={styles.actions}>
              <Button kind="secondary" size="compact" label="Bỏ chọn hết" onPress={() => setSelectedPredecessors([])} />
              <Button size="compact" label="Xong" onPress={() => setPredecessorPickerOpen(false)} />
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, padding: 0, gap: 16, backgroundColor: color.bg },
  heading: { minHeight: 28, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16 },
  headingNarrow: { alignItems: 'flex-start' },
  title: { color: color.text, fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '600' },
  card: { width: '100%', maxWidth: 720, gap: 16, padding: 16, borderWidth: 1, borderColor: color.border, borderRadius: 8, backgroundColor: color.bg },
  cardNarrow: { maxWidth: '100%' },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 16 },
  rowNarrow: { flexDirection: 'column' },
  group: { flex: 1, minWidth: 0, gap: 6 },
  label: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  compactInput: { height: 36, minHeight: 36, paddingHorizontal: 12, paddingVertical: 7, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  compactControl: { minHeight: 36, height: 36, paddingHorizontal: 12, paddingVertical: 7 },
  dateControl: { flex: 1, minWidth: 0 },
  lockedInput: { backgroundColor: '#E5E7EB', color: '#8A8A8A' },
  codeSpacer: { flex: 1, height: 96 },
  textArea: { minHeight: 72, height: 72, paddingHorizontal: 12, paddingTop: 8, textAlignVertical: 'top', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  helperText: { color: color.textMuted, fontFamily: font.family, fontSize: 12, lineHeight: 16 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8, width: '100%' },
  message: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  muted: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  error: { color: '#991B1B', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  notice: { padding: 12, color: '#92400E', backgroundColor: '#FEF3C7', borderRadius: 8, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  readonlyControl: { minHeight: 36, width: '100%', flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: color.border, borderRadius: 8, paddingHorizontal: 12, gap: 8 },
  controlText: { flex: 1, minWidth: 0, color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  arrow: { color: color.textMuted, fontFamily: font.family, fontSize: 14 },
  areaChoices: { gap: 10 },
  areaChoice: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 16, borderWidth: 1, borderColor: color.border, borderRadius: 8, backgroundColor: color.bg },
  areaChoiceSelected: { borderWidth: 2, borderColor: color.primary, backgroundColor: '#DBEAFE' },
  areaChoiceText: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  areaChoiceTextSelected: { color: color.primary, fontWeight: '600' },
  linkText: { color: color.primary, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  modalOverlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: 'rgba(17, 24, 39, 0.45)' },
  modalBackdrop: { ...StyleSheet.absoluteFill },
  predecessorDialog: { width: '100%', maxWidth: 900, maxHeight: '85%', gap: 16, padding: 20, borderRadius: 12, backgroundColor: color.bg },
  predecessorDialogNarrow: { maxWidth: '100%', padding: 16 },
  dialogTitle: { color: color.text, fontFamily: font.family, fontSize: 18, lineHeight: 24, fontWeight: '700' },
  searchInput: { height: 40, borderWidth: 1, borderColor: color.border, borderRadius: 8, paddingHorizontal: 12, color: color.text, outlineWidth: 0 },
  predecessorFilters: { flexDirection: 'row', gap: 12 },
  predecessorFiltersNarrow: { flexDirection: 'column' },
  predecessorFilter: { flex: 1, minHeight: 36, height: 36 },
  predecessorList: { minHeight: 120, maxHeight: 420, borderWidth: 1, borderColor: color.border, borderRadius: 8 },
  predecessorListContent: { padding: 8 },
  predecessorOption: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10, borderBottomWidth: 1, borderColor: color.border },
  predecessorOptionNarrow: { flexWrap: 'wrap', paddingVertical: 8 },
  predecessorOptionSelected: { backgroundColor: '#EFF6FF' },
  predecessorOptionCancelled: { borderColor: '#DC2626', backgroundColor: '#FEF2F2' },
  checkboxMark: { width: 20, height: 20, textAlign: 'center', color: color.primary, borderWidth: 1, borderColor: color.primary, borderRadius: 4, fontSize: 14, lineHeight: 18, fontWeight: '700' },
  checkboxEmpty: { borderColor: color.border },
  predecessorChoiceText: { flex: 1, minWidth: 160, gap: 2 },
  predecessorText: { flex: 1, color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  predecessorArea: { color: color.textMuted, fontFamily: font.family, fontSize: 12, lineHeight: 18 },
  predecessorStatus: { color: color.textMuted, fontFamily: font.family, fontSize: 12, lineHeight: 16 },
  selectedPredecessor: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10, paddingVertical: 6, borderWidth: 1, borderColor: color.border, borderRadius: 8, backgroundColor: color.bg },
  selectedPredecessorText: { flex: 1, minWidth: 0, gap: 2 },
  removePredecessor: { color: color.primary, fontFamily: font.family, fontSize: 13, lineHeight: 20, fontWeight: '600' },
    cancelledNotice: { color: '#991B1B', fontFamily: font.family, fontSize: 12, lineHeight: 16, fontWeight: '600' },
});
