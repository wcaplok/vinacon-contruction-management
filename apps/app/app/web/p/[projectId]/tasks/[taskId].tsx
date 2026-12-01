// MH-W16 Chi tiết Công việc
import { useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { useQueries } from '@tanstack/react-query';
import {
  APPLY_STATUS_LABEL,
  CONCLUSION_LABEL,
  EXCEPTION_STATUSES,
  EXCEPTION_STATUS_LABEL,
  ISSUE_CATEGORY_LABEL,
  ISSUE_LEVEL_LABEL,
  ISSUE_STATUS_LABEL,
  POINT_TIMING_LABEL,
  PROGRESS_STEP_LABEL,
  REOPEN_REASON_LABEL,
  REOPEN_REASON_TYPES,
  REVIEW_PROPOSAL_LABEL,
  REVIEW_REASON_LABEL,
  SCREENS,
  TASK_UNITS,
  TASK_ACTION_RULES,
  TASK_STATUSES,
  TASK_STATUS_LABEL,
  taskCardSchema,
  issueSchema,
  taskDetailSchema,
  timelineItemSchema,
  type IssueDto,
  type Blocker,
  type TaskCardDto,
  type TaskDetailDto,
  type ReopenReasonType,
} from '@vinacon/shared';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { z } from 'zod';
import { buildQueryOptions, useCmd, useQ } from '../../../../../src/api/hooks';
import { ApiClientError, downloadInspectionPdf } from '../../../../../src/api/client';
import { useSession } from '../../../../../src/session';
import { fmtDate, fmtDateTime, fmtDue, fmtNumber, fmtQty } from '../../../../../src/format';
import { Button } from '../../../../../src/ui/Button';
import { InspectionPhotoViewer, type InspectionPhotoEntry } from '../../../../../src/ui/InspectionPhotoViewer';
import { DataTable, type DataColumn } from '../../../../../src/ui/DataTable';
import { TableScrollView } from '../../../../../src/ui/TableScrollView';
import { DateField } from '../../../../../src/ui/DateField';
import { Field } from '../../../../../src/ui/Field';
import { TaskStatusChip } from '../../../../../src/ui/TaskStatusChip';
import { TaskFormPdfMenu } from '../../../../../src/ui/TaskFormPdfMenu';
import { SelectField, type SelectOption } from '../../../../../src/ui/SelectField';
import { WarningChips } from '../../../../../src/ui/WarningChips';
import { color, font } from '../../../../../src/ui/theme';

export const SCREEN = SCREENS.find((screen) => screen.code === 'MH-W16')!;

const crewOptionsSchema = z.array(z.object({ crewId: z.number(), code: z.string(), name: z.string() }));
const unitOptions: SelectOption[] = TASK_UNITS.map((unit) => ({ value: unit, label: unit }));
const issuePageSchema = z.object({ items: z.array(issueSchema), total: z.number() });
const crewReportPrefillSchema = z.object({
  summary: z.string(),
  previousSubmissions: z.array(z.object({
    id: z.number(),
    submissionNo: z.number(),
    summary: z.string(),
    hasBacklog: z.boolean(),
    backlogNote: z.string().nullable(),
    submittedByName: z.string(),
    submittedAt: z.string(),
    isProxy: z.boolean(),
    proxyReason: z.string().nullable(),
    revisionReason: z.string().nullable(),
    reviewedByName: z.string().nullable(),
    reviewedAt: z.string().nullable(),
  })),
  lastRevisionReason: z.string().nullable(),
});
const inspectionDetailSchema = z.object({
  inspection: z.object({
    id: z.number(),
    taskCode: z.string(),
    inspectorName: z.string(),
    recordedAt: z.string(),
    remark: z.string().nullable(),
    isSupplementary: z.boolean(),
  }),
  criteria: z.array(z.object({
    criterionId: z.number(),
    content: z.string(),
    result: z.string(),
    defectDescription: z.string().nullable(),
  })),
  photos: z.array(z.object({
    url: z.string(),
    fileKey: z.string(),
    criterionId: z.number().nullable(),
    takenAt: z.string(),
  })),
});
type InspectionDetail = z.infer<typeof inspectionDetailSchema>;
const dependentsSchema = z.array(z.object({
  id: z.number(),
  code: z.string(),
  name: z.string(),
  status: z.enum(TASK_STATUSES),
  areaCode: z.string(),
}));
const cancelActionLabel = TASK_ACTION_RULES.find((rule) => rule.action === 'CANCEL')!.label;
const setPredecessorsStatuses = TASK_ACTION_RULES.find((rule) => rule.action === 'SET_PREDECESSORS')!.statuses;

interface ChangePlanValues {
  name: string;
  description: string;
  plannedStartDate: string;
  dueDate: string;
  plannedQuantity: string;
  unit: string;
  technicalRequirements: string;
  referenceDocuments: string;
  reason: string;
}

type ChangePlanFields = Partial<Pick<ChangePlanValues,
  'name' | 'description' | 'plannedStartDate' | 'dueDate' | 'unit' | 'technicalRequirements' | 'referenceDocuments'>> & {
    plannedQuantity?: number;
  };

export default function WebTaskDetailScreen() {
  const { projectId: rawProjectId, taskId: rawTaskId, inspectionId: rawInspectionId } = useLocalSearchParams<{ projectId: string; taskId: string; inspectionId?: string | string[] }>();
  const projectId = Number(rawProjectId);
  const taskId = Number(rawTaskId);
  const inspectionIdParam = Array.isArray(rawInspectionId) ? rawInspectionId[0] : rawInspectionId;
  const focusedInspectionIdValue = Number(inspectionIdParam);
  const focusedInspectionId = Number.isSafeInteger(focusedInspectionIdValue) && focusedInspectionIdValue > 0 ? focusedInspectionIdValue : null;
  const { width } = useWindowDimensions();
  const narrow = width < 1200;
  const { me, token } = useSession();
  const project = me?.projects.find((item) => item.id === projectId);
  const canCoordinate = Boolean(project?.roles.includes('COORDINATOR')) && me?.channel === 'WEB';
  const [revokeOpen, setRevokeOpen] = useState(false);
  const [reassignImmediately, setReassignImmediately] = useState(false);
  const [reason, setReason] = useState('');
  const [newCrewId, setNewCrewId] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [exceptionDecision, setExceptionDecision] = useState<{ id: number; approve: boolean } | null>(null);
  const [exceptionNote, setExceptionNote] = useState('');
    const [otherActionsOpen, setOtherActionsOpen] = useState(false);
    const [revisionOpen, setRevisionOpen] = useState(false);
    const [revisionReason, setRevisionReason] = useState('');
    const [completeConfirmOpen, setCompleteConfirmOpen] = useState(false);
    const [completeRefusal, setCompleteRefusal] = useState<{ message: string; blockers: Blocker[] } | null>(null);
    const [supplementaryOpen, setSupplementaryOpen] = useState(false);
    const [supplementaryPointId, setSupplementaryPointId] = useState('');
    const [supplementaryNote, setSupplementaryNote] = useState('');
    const [changePlanOpen, setChangePlanOpen] = useState(false);
    const [showChangePlanDetails, setShowChangePlanDetails] = useState(false);
    const [changePlanValues, setChangePlanValues] = useState<ChangePlanValues>(emptyChangePlanValues());
    const [changePlanErrors, setChangePlanErrors] = useState<Record<string, string>>({});
    const [changePlanMessage, setChangePlanMessage] = useState<string | null>(null);
      const [suspendOpen, setSuspendOpen] = useState(false);
      const [suspendReason, setSuspendReason] = useState('');
      const [suspendMessage, setSuspendMessage] = useState<string | null>(null);
      const [resumeOpen, setResumeOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelMessage, setCancelMessage] = useState<string | null>(null);
    const [reopenOpen, setReopenOpen] = useState(false);
    const [reopenReasonType, setReopenReasonType] = useState<ReopenReasonType>(REOPEN_REASON_TYPES[0]);
    const [reopenDescription, setReopenDescription] = useState('');
    const [reopenMessage, setReopenMessage] = useState<string | null>(null);
  const [logDialogOpen, setLogDialogOpen] = useState(false);
  const [correctsLogId, setCorrectsLogId] = useState<number | null>(null);
  const [logContent, setLogContent] = useState('');
  const [logWorkerCount, setLogWorkerCount] = useState('');
  const [logMessage, setLogMessage] = useState<string | null>(null);
  const [crewReportProxyOpen, setCrewReportProxyOpen] = useState(false);
  const [crewReportSummary, setCrewReportSummary] = useState('');
  const [crewReportHasBacklog, setCrewReportHasBacklog] = useState(false);
  const [crewReportBacklogNote, setCrewReportBacklogNote] = useState('');
  const [crewReportProxyReason, setCrewReportProxyReason] = useState('');
  const [crewReportMessage, setCrewReportMessage] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'INFO' | 'PROGRESS' | 'INSPECTION' | 'ISSUES' | 'REVIEW' | 'HISTORY'>(focusedInspectionId === null ? 'INFO' : 'INSPECTION');
  useEffect(() => {
    if (focusedInspectionId !== null) setActiveTab('INSPECTION');
  }, [focusedInspectionId]);
    const [pdfExportError, setPdfExportError] = useState<string | null>(null);
    const [photoViewerInspectionId, setPhotoViewerInspectionId] = useState<number | null>(null);
    const [page, setPage] = useState(1);
    const pageSize = 20;
    const trackingQuery = useQ('TASK_TRACKING', { projectId, page, pageSize }, { enabled: projectId > 0 });
  const taskQuery = useQ('TASK', { taskId }, { enabled: taskId > 0 });
    const crewReportPrefillQuery = useQ('CREW_REPORT_PREFILL', { taskId }, { enabled: taskId > 0 && canCoordinate });
  const timelineQuery = useQ('TASK_TIMELINE', { taskId }, { enabled: taskId > 0 });
  const photoViewerQuery = useQ('INSPECTION', { inspectionId: photoViewerInspectionId ?? 0 }, { enabled: photoViewerInspectionId !== null });
  const parsedTask = taskDetailSchema.safeParse(taskQuery.data);
  const task = parsedTask.success ? parsedTask.data : null;
  // Thẻ Kiểm tra cần tiêu chí, mô tả lỗi và ghi chú của từng lần kiểm; TASK chỉ trả tóm tắt nên nạp
  // chi tiết bằng INSPECTION cho mọi lần kiểm (issue 63). Khai báo trước các early-return để giữ thứ tự hook.
  const inspectionIds = task === null
    ? []
    : [...new Set(task.points.flatMap((point) => point.inspections.map((inspection) => inspection.id)))];
  const inspectionDetailQueries = useQueries({
    queries: inspectionIds.map((inspectionId) => buildQueryOptions('INSPECTION', { inspectionId })),
  });
  const inspectionDetails = new Map<number, InspectionDetail>();
  inspectionIds.forEach((inspectionId, index) => {
    const parsed = inspectionDetailSchema.safeParse(inspectionDetailQueries[index]?.data);
    if (parsed.success) inspectionDetails.set(inspectionId, parsed.data);
  });
    async function exportInspectionPdf(inspectionId: number): Promise<void> {
      setPdfExportError(null);
      try {
        await downloadInspectionPdf({ inspectionId });
      } catch (cause) {
        setPdfExportError(cause instanceof Error ? cause.message : 'Không tải được phiếu PDF.');
      }
    }
    const parsedCrewReportPrefill = crewReportPrefillSchema.safeParse(crewReportPrefillQuery.data);
  const canViewDependents = canCoordinate || Boolean(project?.roles.includes('PROJECT_MANAGER'));
  const hasProgressUpdates = Boolean(task?.progressUpdates.length);
  const dependentsQuery = useQ('TASK_DEPENDENTS', { taskId }, {
      enabled: taskId > 0 && canViewDependents && (cancelOpen || reopenOpen || task?.status === 'CANCELLED'),
  });
  const parsedDependents = dependentsSchema.safeParse(dependentsQuery.data);
  const dependentRows = parsedDependents.success ? parsedDependents.data : [];
    const notStartedDependents = dependentRows.filter((dependent) =>
      ['UNASSIGNED', 'AWAITING_ACCEPTANCE', 'ACCEPTED'].includes(dependent.status),
    );
  const parsedTaskRows = z.object({ items: z.array(taskCardSchema), total: z.number() }).safeParse(trackingQuery.data);
  const taskRows = parsedTaskRows.success ? parsedTaskRows.data.items : [];
  const taskTotal = parsedTaskRows.success ? parsedTaskRows.data.total : 0;
  const parsedTimeline = timelineItemSchema.array().safeParse(timelineQuery.data);
  const timelineItems = parsedTimeline.success ? parsedTimeline.data : [];
  const parsedPhotoViewer = inspectionDetailSchema.safeParse(photoViewerQuery.data);
  const photoViewerDetail: InspectionDetail | null = parsedPhotoViewer.success ? parsedPhotoViewer.data : null;
  const photoViewerEntries: InspectionPhotoEntry[] = photoViewerDetail === null
    ? []
    : photoViewerDetail.photos.map((photo) => {
      const criterion = photo.criterionId === null
        ? undefined
        : photoViewerDetail.criteria.find((item) => item.criterionId === photo.criterionId);
      return {
        fileKey: photo.fileKey,
        url: photo.url,
        takenAt: photo.takenAt,
        criterion: photo.criterionId === null ? null : criterion?.content ?? null,
        defect: photo.criterionId === null
          ? photoViewerDetail.inspection.remark
          : criterion?.defectDescription ?? null,
      };
    });
    const issuesQuery = useQ('ISSUES', { projectId, taskId, page: 1, pageSize: 5 }, { enabled: projectId > 0 && taskId > 0, allPages: true });
    const parsedIssues = issuePageSchema.safeParse(issuesQuery.data);
    const issueRows = parsedIssues.success ? parsedIssues.data.items : [];
    const issueTotal = parsedIssues.success ? parsedIssues.data.total : 0;
  const loadQuery = useQ('CREW_LOAD', {
    projectId,
    from: task?.plannedStartDate ?? '2000-01-01',
    to: task?.dueDate ?? '2000-01-01',
    ...(task ? { workTypeId: task.workTypeId } : {}),
  }, { enabled: revokeOpen && reassignImmediately && task !== null });
  const parsedCrews = crewOptionsSchema.safeParse(loadQuery.data);
  const crewOptions: SelectOption[] = parsedCrews.success
    ? parsedCrews.data.map((crew) => ({ value: String(crew.crewId), label: `${crew.code} ${crew.name}` }))
    : [];
  const revoke = useCmd('TASK_REVOKE', { invalidate: ['TASK', 'TASK_TRACKING', 'CREW_LOAD', 'REVIEW_REQUESTS'] });
  const decideException = useCmd('EXCEPTION_DECIDE', { invalidate: ['TASK', 'EXCEPTIONS', 'TASK_START_BLOCKERS', 'MY_CREW_TASKS'] });
  const createLog = useCmd('DAILY_LOG_CREATE', { invalidate: ['TASK', 'DAILY_LOGS'] });
    const confirmComplete = useCmd('TASK_CONFIRM_COMPLETE', { invalidate: ['TASK', 'TASK_TRACKING', 'TASK_TIMELINE', 'TASK_COMPLETE_BLOCKERS'] });
    const requestRevision = useCmd('TASK_REQUEST_REVISION', { invalidate: ['TASK', 'TASK_TRACKING', 'TASK_TIMELINE'] });
    const requestSupplementary = useCmd('INSPECTION_REQUEST_SUPPLEMENTARY', { invalidate: ['TASK', 'TASK_TIMELINE', 'INSPECTION'] });
    const changePlan = useCmd('TASK_CHANGE_PLAN', { invalidate: ['TASK', 'TASK_TRACKING', 'TASK_TIMELINE'] });
      const suspendTask = useCmd('TASK_SUSPEND', { invalidate: ['TASK', 'TASK_TRACKING', 'TASK_TIMELINE', 'MY_CREW_TASKS', 'INSPECTION_QUEUE'] });
      const resumeTask = useCmd('TASK_RESUME', { invalidate: ['TASK', 'TASK_TRACKING', 'TASK_TIMELINE', 'MY_CREW_TASKS', 'INSPECTION_QUEUE'] });
  const cancelTask = useCmd('TASK_CANCEL', { invalidate: ['TASK', 'TASK_TRACKING', 'TASK_TIMELINE', 'TASK_DEPENDENTS', 'MY_CREW_TASKS', 'TASK_START_BLOCKERS', 'INSPECTION_QUEUE', 'REVIEW_REQUESTS', 'EXCEPTIONS'] });
    const reopenTask = useCmd('TASK_REOPEN', { invalidate: ['TASK', 'TASK_TRACKING', 'TASK_TIMELINE', 'TASK_DEPENDENTS', 'INSPECTION_QUEUE', 'MY_CREW_TASKS', 'TASK_START_BLOCKERS'] });
    const submitCrewReport = useCmd('CREW_REPORT_SUBMIT', { invalidate: ['TASK', 'TASK_TRACKING', 'TASK_TIMELINE', 'MY_CREW_TASKS', 'CREW_REPORT_PREFILL'] });

  async function submitRevoke() {
    if (!task || !reason.trim()) return;
    try {
      await revoke.mutateAsync({ taskId: task.id, reason: reason.trim(), ...(reassignImmediately && newCrewId ? { newCrewId: Number(newCrewId) } : {}) });
      setRevokeOpen(false);
      setMessage(reassignImmediately ? 'Đã thu hồi và giao Công việc cho Tổ mới.' : `Đã thu hồi Công việc về trạng thái ${TASK_STATUS_LABEL.UNASSIGNED}.`);
      setReason('');
      setNewCrewId('');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Không thể thu hồi Công việc.');
    }
  }

  async function submitExceptionDecision() {
    if (!exceptionDecision) return;
    try {
      await decideException.mutateAsync({ exceptionId: exceptionDecision.id, approve: exceptionDecision.approve, ...(exceptionNote.trim() ? { note: exceptionNote.trim() } : {}) });
      setExceptionDecision(null);
      setExceptionNote('');
      setMessage('Đã ghi quyết định ngoại lệ.');
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Không thể ghi quyết định ngoại lệ.');
    }
  }

  function openLogDialog(correctionId: number | null = null) {
    setCorrectsLogId(correctionId);
    setLogContent('');
    setLogWorkerCount('');
    setLogMessage(null);
    setLogDialogOpen(true);
  }

  async function submitLog() {
    if (!task || !logContent.trim()) return;
    const normalizedWorkers = logWorkerCount.trim();
    const workerCount = normalizedWorkers ? Number(normalizedWorkers) : undefined;
    if (workerCount !== undefined && (!Number.isSafeInteger(workerCount) || workerCount <= 0)) {
      setLogMessage('Số người phải là số nguyên lớn hơn 0.');
      return;
    }
    try {
      await createLog.mutateAsync({
        taskId: task.id,
        content: logContent.trim(),
        ...(workerCount === undefined ? {} : { workerCount }),
        ...(correctsLogId === null ? {} : { correctsLogId }),
      });
      setLogDialogOpen(false);
      setLogMessage(null);
      setMessage(correctsLogId === null ? 'Đã ghi nhật ký.' : 'Đã ghi dòng đính chính.');
    } catch (error) {
      setLogMessage(error instanceof Error ? error.message : 'Không thể ghi nhật ký.');
    }
  }

    async function submitConfirmComplete() {
      if (!task) return;
      try {
        await confirmComplete.mutateAsync({ taskId: task.id });
      setCompleteConfirmOpen(false);
        setMessage('Đã xác nhận Hoàn tất Công việc.');
      } catch (error) {
      if (error instanceof ApiClientError && error.body.error.code === 'BLOCKED') {
        setCompleteConfirmOpen(false);
        setCompleteRefusal({
          message: completeBlockerMessage(error.body.error.blockers ?? [], error.body.error.message),
          blockers: error.body.error.blockers ?? [],
        });
        return;
      }
        setMessage(error instanceof Error ? error.message : 'Không thể xác nhận Hoàn tất Công việc.');
      }
    }

    async function submitRevisionRequest() {
      if (!task || !revisionReason.trim()) return;
      try {
        await requestRevision.mutateAsync({ taskId: task.id, reason: revisionReason.trim() });
        setRevisionOpen(false);
        setRevisionReason('');
        setMessage('Đã gửi yêu cầu xem lại.');
      } catch (error) {
        setMessage(error instanceof Error ? error.message : 'Không thể gửi yêu cầu xem lại.');
      }
    }

    function openCrewReportProxy() {
      const prefill = parsedCrewReportPrefill.success ? parsedCrewReportPrefill.data : null;
      setCrewReportSummary(prefill?.summary ?? '');
      setCrewReportHasBacklog(false);
      setCrewReportBacklogNote('');
      setCrewReportProxyReason('');
      setCrewReportMessage(null);
      setCrewReportProxyOpen(true);
    }

    async function submitCrewReportProxy() {
      if (!task) return;
      if (!crewReportSummary.trim() || (crewReportHasBacklog && !crewReportBacklogNote.trim()) || !crewReportProxyReason.trim()) {
        setCrewReportMessage('Nhập tóm tắt kết quả và lý do gửi thay; ghi nội dung tồn đọng nếu còn tồn đọng.');
        return;
      }
      try {
        await submitCrewReport.mutateAsync({
          taskId: task.id,
          summary: crewReportSummary.trim(),
          hasBacklog: crewReportHasBacklog,
          ...(crewReportHasBacklog ? { backlogNote: crewReportBacklogNote.trim() } : {}),
          proxyReason: crewReportProxyReason.trim(),
        });
        setCrewReportProxyOpen(false);
        setCrewReportMessage(null);
        setMessage('Đã gửi báo cáo cấp tổ thay.');
      } catch (error) {
        setCrewReportMessage(error instanceof Error ? error.message : 'Không gửi được báo cáo cấp tổ thay.');
      }
    }

    async function submitSupplementaryRequest() {
      if (!task || !supplementaryPointId) return;
      try {
        await requestSupplementary.mutateAsync({
          taskId: task.id,
          inspectionPointId: Number(supplementaryPointId),
          ...(supplementaryNote.trim() ? { note: supplementaryNote.trim() } : {}),
        });
        setSupplementaryOpen(false);
        setSupplementaryPointId('');
        setSupplementaryNote('');
        setMessage('Đã gửi yêu cầu kiểm bổ sung.');
      } catch (error) {
        setMessage(error instanceof Error ? error.message : 'Không thể gửi yêu cầu kiểm bổ sung.');
      }
    }

    function openChangePlan() {
      if (!task) return;
      setChangePlanValues({
        name: task.name,
        description: task.description ?? '',
        plannedStartDate: task.plannedStartDate,
        dueDate: task.dueDate,
        plannedQuantity: task.plannedQuantity === null ? '' : fmtNumber(task.plannedQuantity),
        unit: task.unit ?? '',
        technicalRequirements: task.technicalRequirements ?? '',
        referenceDocuments: task.referenceDocuments ?? '',
        reason: '',
      });
      setChangePlanErrors({});
      setChangePlanMessage(null);
      setShowChangePlanDetails(false);
      setChangePlanOpen(true);
    }

    function updateChangePlanValue(key: keyof ChangePlanValues, value: string) {
      setChangePlanValues((current) => ({ ...current, [key]: value }));
      setChangePlanErrors((current) => key === 'plannedStartDate' || key === 'dueDate'
        ? { ...current, plannedStartDate: '', dueDate: '' }
        : { ...current, [key]: '' });
      setChangePlanMessage(null);
    }

    function validateChangePlan(): boolean {
      if (!task) return false;
      const errors: Record<string, string> = {};
      const plannedStartDate = toIsoPlanDate(changePlanValues.plannedStartDate);
      const dueDate = toIsoPlanDate(changePlanValues.dueDate);
      if (!changePlanValues.name.trim()) errors.name = 'Nhập tên Công việc.';
      if (!plannedStartDate) errors.plannedStartDate = 'Chọn ngày bắt đầu theo định dạng dd/mm/yyyy.';
      if (!dueDate) errors.dueDate = 'Chọn hạn theo định dạng dd/mm/yyyy.';
      else if (plannedStartDate && dueDate < plannedStartDate) errors.dueDate = 'Hạn không được trước ngày bắt đầu dự kiến.';
      const quantityText = changePlanValues.plannedQuantity.trim();
      const validQuantityText = /^\d+(?:,\d{1,2})?$/.test(quantityText);
      const quantity = quantityText && validQuantityText ? Number(quantityText.replace(',', '.')) : null;
      if (quantityText && !validQuantityText) {
        errors.plannedQuantity = 'Dùng dấu phẩy cho phần thập phân, tối đa hai chữ số.';
      } else if (quantityText && (quantity === null || !Number.isFinite(quantity) || quantity <= 0)) {
        errors.plannedQuantity = 'Khối lượng dự kiến phải lớn hơn 0.';
      } else if (!quantityText && task.plannedQuantity !== null) {
        errors.plannedQuantity = 'Nhập khối lượng dự kiến hoặc giữ lại giá trị hiện tại.';
      }
      if (quantityText && !changePlanValues.unit) errors.unit = 'Chọn đơn vị khi đã nhập khối lượng dự kiến.';
      if (!quantityText && task.plannedQuantity === null && changePlanValues.unit) errors.unit = 'Chỉ chọn đơn vị khi có khối lượng dự kiến.';
      if (hasProgressUpdates && changePlanValues.unit !== task.unit) errors.unit = 'Không thể đổi đơn vị sau khi đã cập nhật tiến độ.';
      if (!changePlanValues.reason.trim()) errors.reason = 'Nhập lý do điều chỉnh.';
      setChangePlanErrors(errors);
      return Object.values(errors).every((error) => !error);
    }

    async function submitChangePlan() {
      if (!task || !validateChangePlan()) return;
      const fields = getChangePlanFields(task, changePlanValues);
      if (Object.keys(fields).length === 0) return;
      setChangePlanMessage(null);
      try {
        await changePlan.mutateAsync({ taskId: task.id, ...fields, reason: changePlanValues.reason.trim() });
        setChangePlanOpen(false);
        setMessage('Đã lưu thay đổi kế hoạch và nội dung Công việc.');
      } catch (error) {
        setChangePlanMessage(error instanceof Error ? error.message : 'Không thể lưu thay đổi kế hoạch Công việc.');
      }
    }

    async function submitSuspend() {
      if (!task || !suspendReason.trim()) return;
      setSuspendMessage(null);
      try {
        await suspendTask.mutateAsync({ taskId: task.id, reason: suspendReason.trim() });
        setSuspendOpen(false);
        setSuspendReason('');
        setMessage('Đã tạm dừng Công việc.');
      } catch (error) {
        setSuspendMessage(error instanceof Error ? error.message : 'Không thể thực hiện thao tác này.');
      }
    }

    async function submitResume() {
      if (!task) return;
      try {
        await resumeTask.mutateAsync({ taskId: task.id });
        setResumeOpen(false);
        setMessage('Đã tiếp tục Công việc.');
      } catch (error) {
        setMessage(error instanceof Error ? error.message : 'Không thể thực hiện thao tác này.');
      }
    }

  async function submitCancel() {
    if (!task || !cancelReason.trim()) return;
    setCancelMessage(null);
    try {
      await cancelTask.mutateAsync({ taskId: task.id, reason: cancelReason.trim() });
      setCancelOpen(false);
      setCancelReason('');
      setMessage(`Đã hủy Công việc ${task.code}.`);
    } catch (error) {
      setCancelMessage(error instanceof Error ? error.message : 'Không thể hủy Công việc.');
    }
    }

    function openReopenDialog() {
      setReopenReasonType(REOPEN_REASON_TYPES[0]);
      setReopenDescription('');
      setReopenMessage(null);
      setReopenOpen(true);
    }

    async function submitReopen() {
      if (!task || !reopenDescription.trim()) return;
      setReopenMessage(null);
      try {
        await reopenTask.mutateAsync({
          taskId: task.id,
          reasonType: reopenReasonType,
          description: reopenDescription.trim(),
        });
        setReopenOpen(false);
        setMessage(`Đã mở lại Công việc ${task.code}; các mốc sau thi công đang chờ QC kiểm lại.`);
      } catch (error) {
        setReopenMessage(error instanceof Error ? error.message : 'Không thể mở lại Công việc.');
      }
    }

    function closeTaskDetail() {
      if (router.canGoBack()) router.back();
      else router.replace(`/web/p/${projectId}/tasks` as never);
    }

  if (!Number.isSafeInteger(taskId) || taskId <= 0) return <Text style={styles.state}>Không tìm thấy Công việc.</Text>;
  if (taskQuery.isLoading) return <ActivityIndicator style={styles.loading} color={color.primary} />;
  if (taskQuery.error || !task) return <Text accessibilityRole="alert" style={styles.error}>{taskQuery.error instanceof Error ? taskQuery.error.message : 'Không tải được chi tiết Công việc.'}</Text>;

  const assignAction = task.allowedActions.find((action) => action.action === 'ASSIGN');
  const editDraftAction = task.allowedActions.find((action) => action.action === 'EDIT_DRAFT');
  const revokeAction = task.allowedActions.find((action) => action.action === 'REVOKE');
    const cancelAction = task.allowedActions.find((action) => action.action === 'CANCEL');
    const reopenAction = task.allowedActions.find((action) => action.action === 'REOPEN');
  const reviewAction = task.allowedActions.find((action) => action.action === 'REVIEW_DECIDE');
    const completeAction = task.allowedActions.find((action) => action.action === 'CONFIRM_COMPLETE');
    const revisionAction = task.allowedActions.find((action) => action.action === 'REQUEST_REVISION');
    const supplementaryAction = task.allowedActions.find((action) => action.action === 'REQUEST_SUPPLEMENTARY');
    const submitReportProxyAction = task.allowedActions.find((action) => action.action === 'SUBMIT_REPORT_PROXY');
    const createIssueAction = task.allowedActions.find((action) => action.action === 'CREATE_ISSUE');
    const writeLogAction = task.allowedActions.find((action) => action.action === 'WRITE_LOG');
      const changePlanAction = task.allowedActions.find((action) => action.action === 'CHANGE_PLAN');
      const suspendAction = task.allowedActions.find((action) => action.action === 'SUSPEND');
      const resumeAction = task.allowedActions.find((action) => action.action === 'RESUME');
      const changePlanFields = getChangePlanFields(task, changePlanValues);
      const changePlanStartDate = toIsoPlanDate(changePlanValues.plannedStartDate);
      const changePlanDueDate = toIsoPlanDate(changePlanValues.dueDate);
      const changePlanStartError = changePlanStartDate ? '' : 'Chọn ngày bắt đầu theo định dạng dd/mm/yyyy.';
      const changePlanDueError = !changePlanDueDate
        ? 'Chọn hạn theo định dạng dd/mm/yyyy.'
        : changePlanStartDate && changePlanDueDate < changePlanStartDate
          ? 'Hạn không được trước ngày bắt đầu dự kiến.'
          : '';
      const changePlanHasDateError = Boolean(changePlanStartError || changePlanDueError);
    const originalLog = correctsLogId === null ? null : task.dailyLogs.find((log) => log.id === correctsLogId) ?? null;
    const exceptionAction = task.allowedActions.find((action) => action.action === 'EXCEPTION_DECIDE');
    const exceptionDecisionLabels = exceptionAction?.label.split(', ') ?? [];
    const latestCrewReportEvent = task.latestCrewReport
      ? timelineItems.find((item) => item.kind === 'CREW_REPORT' && item.refId === task.latestCrewReport?.id)
      : undefined;
    const cancellationEvent = task.status === 'CANCELLED' ? timelineItems.find((item) => item.kind === 'STATUS') : undefined;
    // Issue 63: thẻ Kiểm tra phải hiện đủ mọi lần kiểm (gồm lần Không đạt và kiểm bổ sung), mới nhất ở trên.
    const summaryInspections = task.points.flatMap((point) => [...point.inspections]
      .sort((a, b) => Date.parse(a.recordedAt) - Date.parse(b.recordedAt))
      .map((inspection, index) => ({ point, inspection, inspectionNo: index + 1 })))
      .sort((a, b) => Date.parse(b.inspection.recordedAt) - Date.parse(a.inspection.recordedAt));
    const inspectionSummary = <View style={styles.summaryCard}>
      <Text style={styles.sectionTitle}>Kiểm tra</Text>
      {summaryInspections.length === 0 ? <Text style={styles.meta}>Chưa có lần kiểm được ghi nhận.</Text> : summaryInspections.map(({ point, inspection, inspectionNo }) => {
        const detail = inspectionDetails.get(inspection.id) ?? null;
        const inspectionForm = detail?.inspection.isSupplementary
          ? 'Kiểm bổ sung'
          : inspection.previousInspectionId !== null ? 'Kiểm lại' : POINT_TIMING_LABEL[point.timing];
        return <View key={inspection.id} style={styles.summaryInspectionRow}>
          <View style={styles.summaryInspectionText}>
            <Text style={styles.body}>{`Lần ${inspectionNo} · ${inspectionForm} · ${inspection.inspectorName} · ${fmtDate(inspection.recordedAt)}`}</Text>
          </View>
          <Text style={[styles.result, inspection.conclusion === 'PASS' ? styles.pass : styles.notPass]}>{CONCLUSION_LABEL[inspection.conclusion]}</Text>
          <Pressable accessibilityRole="button" onPress={() => void exportInspectionPdf(inspection.id)}>
            <Text style={styles.exportLabel}>Xuất phiếu PDF</Text>
          </Pressable>
        </View>;
      })}
      {pdfExportError ? <Text accessibilityRole="alert" style={styles.error}>{pdfExportError}</Text> : null}
    </View>;
    const inspectionHistoryRows = focusedInspectionId === null
      ? summaryInspections
      : summaryInspections.filter(({ inspection }) => inspection.id === focusedInspectionId);
    const inspectionHistory = inspectionHistoryRows.length === 0
      ? <Text style={styles.meta}>{focusedInspectionId === null ? 'Chưa có lần kiểm được ghi nhận.' : 'Không tìm thấy lần kiểm này trong Công việc.'}</Text>
      : <>
        {inspectionHistoryRows.map(({ point, inspection, inspectionNo }) => {
          const detail = inspectionDetails.get(inspection.id) ?? null;
          const inspectionForm = detail?.inspection.isSupplementary
            ? 'Kiểm bổ sung'
          : inspection.previousInspectionId !== null ? 'Kiểm lại' : POINT_TIMING_LABEL[point.timing];
          const applyLabel = inspection.applyStatus === 'HELD' && task.status === 'SUSPENDED'
            ? APPLY_STATUS_LABEL.HELD
            : inspection.applyStatus === 'NOT_APPLIED' ? APPLY_STATUS_LABEL.NOT_APPLIED : null;
          const defectCriteria = detail === null
            ? []
            : detail.criteria.filter((criterion) => criterion.result === 'FAIL' || criterion.defectDescription);
          return <View key={inspection.id} style={styles.inspectionBlock}>
            <View style={styles.inspectionHeader}>
              <View style={styles.summaryInspectionText}>
                <Text style={styles.itemTitle}>{`Lần ${inspectionNo} · ${inspectionForm}`}</Text>
                <Text style={styles.meta}>{`${point.name} · ${POINT_TIMING_LABEL[point.timing]}`}</Text>
                <Text style={styles.meta}>{`${inspection.inspectorName} · ${fmtDateTime(inspection.recordedAt)}`}</Text>
              </View>
              <Text style={[styles.result, inspection.conclusion === 'PASS' ? styles.pass : styles.notPass]}>{CONCLUSION_LABEL[inspection.conclusion]}</Text>
            </View>
            {applyLabel ? <Text style={styles.meta}>{applyLabel}</Text> : null}
            {detail === null ? <Text style={styles.meta}>Đang tải chi tiết lần kiểm…</Text> : null}
            {detail !== null && detail.criteria.length === 0 ? <Text style={styles.meta}>Lần kiểm không ghi tiêu chí.</Text> : null}
            {detail !== null && detail.criteria.length > 0 ? <View style={styles.criteriaTable}>
              {detail.criteria.map((criterion) => <View key={criterion.criterionId} style={styles.criteriaRow}>
                <Text style={styles.criteriaContent}>{criterion.content}</Text>
                <Text style={[styles.result, criterion.result === 'PASS' ? styles.pass : styles.notPass]}>{CONCLUSION_LABEL[criterion.result === 'PASS' ? 'PASS' : 'FAIL']}</Text>
                {criterion.defectDescription ? <Pressable
                  accessibilityRole={inspection.photoCount > 0 ? 'button' : undefined}
                  accessibilityLabel={inspection.photoCount > 0 ? `Xem ${inspection.photoCount} ảnh của lần kiểm ${inspectionNo}` : undefined}
                  disabled={inspection.photoCount === 0}
                  onPress={() => setPhotoViewerInspectionId(inspection.id)}
                >
                  <Text style={styles.defectText}>{`Mô tả lỗi: ${criterion.defectDescription}`}</Text>
                </Pressable> : null}
              </View>)}
            </View> : null}
            {detail?.inspection.remark ? <Text style={styles.meta}>{`Ghi chú: ${detail.inspection.remark}`}</Text> : null}
            {defectCriteria.length > 0 && inspection.photoCount === 0 ? <Text style={styles.meta}>Lần kiểm Không đạt chưa có ảnh minh chứng.</Text> : null}
            <View style={styles.inspectionFooter}>
              {inspection.photoCount > 0 ? <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Xem ${inspection.photoCount} ảnh của lần kiểm ${inspectionNo}`}
                onPress={() => setPhotoViewerInspectionId(inspection.id)}
              >
                <Text style={styles.photoCountLabel}>{`${inspection.photoCount} ảnh`}</Text>
              </Pressable> : <Text style={styles.meta}>Không có ảnh</Text>}
              <Pressable accessibilityRole="button" onPress={() => void exportInspectionPdf(inspection.id)}>
                <Text style={styles.exportLabel}>Xuất phiếu PDF</Text>
              </Pressable>
            </View>
          </View>;
        })}
        {pdfExportError ? <Text accessibilityRole="alert" style={styles.error}>{pdfExportError}</Text> : null}
      </>;
      const supplementaryPoints = task.points.filter((point) => point.timing === 'AFTER');
      const hasOtherActions = Boolean(createIssueAction || writeLogAction || reviewAction || revokeAction || changePlanAction || suspendAction || resumeAction || cancelAction || editDraftAction);
    const taskColumns: DataColumn<TaskCardDto>[] = [
        { key: 'code', label: 'Mã', width: 80, render: (row) => <Text style={styles.cellStrong}>{row.code}</Text> },
        { key: 'name', label: 'Tên Công việc', width: 190, render: (row) => <Text numberOfLines={2} style={styles.cell}>{row.name}</Text> },
        { key: 'status', label: 'Trạng thái', width: 250, render: (row) => <Text numberOfLines={2} style={styles.cell}>{TASK_STATUS_LABEL[row.status]}</Text> },
    ];

  return (
    <ScrollView contentContainerStyle={styles.page} showsVerticalScrollIndicator={false}>
      {message ? <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text> : null}
      {revokeAction?.disabledReason ? <Text style={styles.notice}>{revokeAction.disabledReason}</Text> : null}

        <View style={[styles.workspace, narrow && styles.workspaceNarrow]}>
          <View style={[styles.taskListPanel, narrow && styles.taskListPanelNarrow]}>
            <View style={styles.taskListHeading}>
                  <Text style={styles.panelTitle}>Theo dõi Công việc</Text>
            </View>
            {trackingQuery.isLoading ? <ActivityIndicator color={color.primary} /> : null}
            {trackingQuery.error ? <Text accessibilityRole="alert" style={styles.error}>{trackingQuery.error instanceof Error ? trackingQuery.error.message : 'Không tải được danh sách Công việc.'}</Text> : null}
            <DataTable
              columns={taskColumns}
              rows={taskRows}
                tableWidth={520}
              getRowKey={(row) => row.id}
              getRowBackgroundColor={(row) => row.id === task.id ? '#EFF6FF' : undefined}
              onRowPress={(row) => router.replace(`/web/p/${projectId}/tasks/${row.id}` as never)}
              emptyLabel="Chưa có Công việc trong dự án."
            />
              <View style={styles.pagination}>
                <Text style={styles.pageSummary}>{taskTotal === 0 ? '0 Công việc' : `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, taskTotal)} trên ${taskTotal}`}</Text>
                <View style={styles.pageControls}>
                  <Pressable accessibilityRole="button" accessibilityState={{ disabled: page <= 1 }} disabled={page <= 1} onPress={() => setPage((current) => Math.max(1, current - 1))}>
                    <Text style={[styles.pageControlText, page <= 1 && styles.pageControlDisabled]}>‹ Trước</Text>
                  </Pressable>
                  <Text style={styles.pageNumber}>Trang {page}</Text>
                  <Pressable accessibilityRole="button" accessibilityState={{ disabled: page >= Math.ceil(taskTotal / pageSize) }} disabled={page >= Math.ceil(taskTotal / pageSize)} onPress={() => setPage((current) => current + 1)}>
                    <Text style={[styles.pageControlText, page >= Math.ceil(taskTotal / pageSize) && styles.pageControlDisabled]}>Sau ›</Text>
                  </Pressable>
                </View>
              </View>
          </View>

          <View style={[styles.detailPanel, narrow && styles.detailPanelNarrow]}>
            <View style={styles.detailSummary}>
              <View style={styles.detailTitleRow}>
                <Text numberOfLines={2} style={styles.detailTaskTitle}>{task.code} {task.name}</Text>
                <View style={styles.detailTitleActions}>
                  <TaskStatusChip status={task.status} />
                  <Button size="compact" kind="secondary" label="Đóng" accessibilityLabel="Đóng chi tiết Công việc" onPress={closeTaskDetail} />
                </View>
              </View>
              <Text style={styles.meta}>
                      {task.areaName} · {task.assignment?.crewName ?? 'Chưa giao Tổ'} · {fmtDue(task)}
                      {cancellationEvent ? ` · Hủy ${fmtDateTime(cancellationEvent.at)}${cancellationEvent.reason ? ` · Lý do: ${cancellationEvent.reason}` : ''}` : ''}
                    </Text>
                  {reopenAction ? <View style={styles.reopenActionGroup}>
                    <Button size="compact" label={reopenAction.label} disabled={!reopenAction.enabled || reopenTask.isPending} onPress={openReopenDialog} />
                    {!reopenAction.enabled && reopenAction.disabledReason ? <Text style={styles.reopenWarning}>{reopenAction.disabledReason}</Text> : null}
                  </View> : null}
                  {task.status === 'SUSPENDED' && task.suspendReason ? <Text style={styles.notice}>Lý do tạm dừng: {task.suspendReason}</Text> : null}
                    {task.status === 'CANCELLED' ? <Text style={styles.cancelledNotice}>{`Công việc ${TASK_STATUS_LABEL.CANCELLED} không làm tiếp được và không có nút ${cancelActionLabel}.`}</Text> : null}
                {task.status !== 'CANCELLED' ? <WarningChips warnings={task.warnings} /> : null}
                <View style={[styles.headerActions, narrow && styles.headerActionsNarrow]}>
                    {editDraftAction ? <View style={styles.reopenActionGroup}>
                      <Button size="compact" kind="secondary" label={editDraftAction.label} disabled={!editDraftAction.enabled} onPress={() => router.push(`/web/p/${projectId}/tasks/edit?taskId=${task.id}` as never)} />
                      {!editDraftAction.enabled && editDraftAction.disabledReason ? <Text style={styles.reopenWarning}>{editDraftAction.disabledReason}</Text> : null}
                    </View> : null}
                    {assignAction ? <View style={styles.reopenActionGroup}>
                      <Button size="compact" label={assignAction.label} disabled={!assignAction.enabled} onPress={() => router.push(`/web/p/${projectId}/assign?taskId=${task.id}` as never)} />
                      {!assignAction.enabled && assignAction.disabledReason ? <Text style={styles.reopenWarning}>{assignAction.disabledReason}</Text> : null}
                    </View> : null}
                    {completeAction ? <View style={styles.completeActionGroup}>
                      <Button size="compact" label={completeAction.label} disabled={!completeAction.enabled || confirmComplete.isPending} onPress={() => setCompleteConfirmOpen(true)} />
                      {!completeAction.enabled ? <Pressable accessibilityRole="link" onPress={() => setCompleteRefusal({
                        message: completeBlockerMessage(completeAction.blockers, completeAction.disabledReason ?? 'Chưa đủ điều kiện xác nhận Hoàn tất.'),
                        blockers: completeAction.blockers,
                      })}>
                        <Text style={styles.completeWarning}>{completeAction.disabledReason ?? 'Xem mục cần xử lý trước ›'}</Text>
                      </Pressable> : null}
                    </View> : null}
                      {submitReportProxyAction ? <Button size="compact" label={submitReportProxyAction.label} disabled={!submitReportProxyAction.enabled || submitCrewReport.isPending || crewReportPrefillQuery.isLoading} onPress={openCrewReportProxy} /> : null}
                  {revisionAction ? <Button size="compact" kind="secondary" label={revisionAction.label} disabled={!revisionAction.enabled} onPress={() => { setRevisionReason(''); setRevisionOpen(true); }} /> : null}
                    {supplementaryAction ? <Button size="compact" kind="secondary" label={supplementaryAction.label} disabled={!supplementaryAction.enabled || supplementaryPoints.length === 0} onPress={() => { setSupplementaryPointId(String(supplementaryPoints[0]?.id ?? '')); setSupplementaryNote(''); setSupplementaryOpen(true); }} /> : null}
                    {hasOtherActions ? <Button size="compact" kind="secondary" label="Thao tác khác" onPress={() => setOtherActionsOpen(true)} /> : null}
                  <TaskFormPdfMenu taskId={task.id} />
                </View>
            </View>
            <View style={styles.tabs} accessibilityRole="tablist">
              {([
                ['INFO', 'Thông tin'],
                ['PROGRESS', 'Tiến độ và nhật ký'],
                ['INSPECTION', 'Kiểm tra'],
                ['ISSUES', 'Vướng mắc'],
                ['REVIEW', 'Xem xét, ngoại lệ'],
                ['HISTORY', 'Lịch sử'],
              ] as const).map(([tab, label]) => <Pressable key={tab} accessibilityRole="tab" accessibilityState={{ selected: activeTab === tab }} onPress={() => setActiveTab(tab)} style={[styles.tab, activeTab === tab && styles.tabSelected]}>
                <Text numberOfLines={1} style={[styles.tabText, activeTab === tab && styles.tabTextSelected]}>{label}</Text>
              </Pressable>)}
            </View>

          <View style={styles.detailColumns}>
          <View style={styles.mainColumn}>
              {activeTab === 'INFO' ? <>
                {task.status === 'CANCELLED' && canViewDependents && (dependentRows.length > 0 || dependentsQuery.isLoading || dependentsQuery.error) ? <View style={styles.summaryCard}>
                  <Text style={styles.sectionTitle}>{`Công việc nhận ${task.code} làm việc tiền nhiệm (${dependentRows.length})`}</Text>
                  {dependentsQuery.isLoading ? <ActivityIndicator color={color.primary} /> : null}
                  {dependentsQuery.error ? <View style={styles.dependentError}>
                    <Text style={styles.error}>{dependentsQuery.error instanceof Error ? dependentsQuery.error.message : 'Không tải được danh sách Công việc phụ thuộc.'}</Text>
                    <Button size="compact" kind="secondary" label="Tải lại" onPress={() => void dependentsQuery.refetch()} />
                  </View> : null}
                  {dependentRows.map((dependent) => <View key={dependent.id} style={styles.cancelDependentRow}>
                    <View style={styles.cancelDependentInfo}>
                      <View style={styles.rowBetween}>
                        <Text style={styles.itemTitle}>{dependent.code} {dependent.name}</Text>
                        <TaskStatusChip status={dependent.status} />
                      </View>
                      <Pressable
                        accessibilityRole="link"
                        onPress={() => router.push((canCoordinate && setPredecessorsStatuses.includes(dependent.status)
                          ? `/web/p/${projectId}/tasks/edit?taskId=${dependent.id}&mode=predecessors`
                          : `/web/p/${projectId}/tasks/${dependent.id}`) as never)}
                      >
                        <Text style={styles.exportLabel}>Khai báo lại việc tiền nhiệm ›</Text>
                      </Pressable>
                    </View>
                  </View>)}
                  {dependentRows.length > 0 ? <Text style={styles.meta}>Điều phối viên phụ trách đã nhận thông báo để khai báo lại việc tiền nhiệm.</Text> : null}
                </View> : null}
                {task.status === 'CANCELLED' ? <Text style={styles.meta}>Lịch sử, các lần kiểm, ảnh và vướng mắc của Công việc được giữ nguyên để truy vết.</Text> : null}
                <View style={styles.summaryCard}>
                  <Text style={styles.sectionTitle}>Báo cáo cấp tổ</Text>
                    {task.latestCrewReport ? <View style={styles.crewReportEntry}>
                      <View style={styles.rowBetween}>
                        <Text style={styles.body}>{task.latestCrewReport.summary}</Text>
                        {task.latestCrewReport.isProxy ? <Text style={styles.crewReportProxyPill}>Gửi thay</Text> : null}
                      </View>
                      <Text style={styles.meta}>{`Lần gửi #${task.latestCrewReport.submissionNo} · ${latestCrewReportEvent?.actorName ?? task.assignment?.leaderName ?? 'Tổ trưởng'} · Tổ trưởng${latestCrewReportEvent ? ` · ${fmtDate(latestCrewReportEvent.at.slice(0, 10))}` : ''}`}</Text>
                      <Text style={styles.meta}>{`Tồn đọng: ${task.latestCrewReport.hasBacklog ? 'Có' : 'Không'}`}</Text>
                      {task.latestCrewReport.hasBacklog && task.latestCrewReport.backlogNote ? <Text style={styles.meta}>Nội dung tồn đọng: {task.latestCrewReport.backlogNote}</Text> : null}
                      {task.latestCrewReport.isProxy && latestCrewReportEvent?.reason ? <Text style={styles.meta}>Lý do gửi thay: {latestCrewReportEvent.reason}</Text> : null}
                      {task.latestCrewReport.revisionReason ? <Text style={styles.crewReportRevision}>Yêu cầu xem lại: {task.latestCrewReport.revisionReason}</Text> : null}
                    </View> : <Text style={styles.meta}>Chưa có báo cáo cấp tổ.</Text>}
                    {crewReportPrefillQuery.error && canCoordinate ? <Text style={styles.error}>Không tải được các lần gửi trước.</Text> : null}
                </View>
                {inspectionSummary}
                <View style={styles.summaryCard}>
                  <Text style={styles.sectionTitle}>Vướng mắc</Text>
                  {issuesQuery.isLoading ? <ActivityIndicator color={color.primary} /> : null}
                  {issuesQuery.error ? <Text style={styles.error}>{issuesQuery.error instanceof Error ? issuesQuery.error.message : 'Không tải được vướng mắc.'}</Text> : null}
                  {!issuesQuery.isLoading && !issuesQuery.error && issueRows.length === 0 ? <Text style={styles.meta}>Chưa ghi nhận vướng mắc.</Text> : null}
                  {issueRows.map((issue: IssueDto) => <View key={issue.id} style={styles.summaryIssueRow}>
                    <View style={styles.summaryIssueCopy}>
                      <Text style={styles.meta}>{ISSUE_CATEGORY_LABEL[issue.category]}</Text>
                      <Text style={styles.body}>{issue.content}</Text>
                    </View>
                    <Text style={styles.pendingPill}>{ISSUE_STATUS_LABEL[issue.status]}</Text>
                  </View>)}
                </View>
                <View style={styles.summaryCard}>
                  <Text style={styles.sectionTitle}>Thông tin</Text>
                  <Info label="Loại công việc" value={`${task.workTypeCode} ${task.workTypeName}`} />
                  <Info label="Ngày bắt đầu – Hạn" value={`${fmtDate(task.plannedStartDate)} – ${fmtDate(task.effectiveDueDate)}`} />
                  <Info label="Khối lượng" value={task.plannedQuantity === null ? 'Chưa khai báo' : fmtQty(task.cumulativeQuantity, task.plannedQuantity, task.unit ?? '')} />
                  <Info label="Yêu cầu kỹ thuật" value={task.technicalRequirements || '—'} />
                  <Info label="Tài liệu" value={task.referenceDocuments || '—'} />
                </View>
              </> : null}

            {activeTab === 'INSPECTION' ? inspectionHistory : null}
        </View>

            <View style={styles.sideColumn}>

              {activeTab === 'PROGRESS' ? <View style={styles.card}>
              <Text style={styles.sectionTitle}>Tiến độ và nhật ký</Text>
              <Text style={styles.tableTitle}>Tiến độ</Text>
              <TableScrollView>
                <View style={styles.table}>
                  <View style={styles.tableHeader}>
                    <Text numberOfLines={1} style={[styles.tableHeading, styles.progressTime]}>Thời điểm</Text>
                    <Text numberOfLines={1} style={[styles.tableHeading, styles.progressStep]}>Bước</Text>
                    <Text numberOfLines={1} style={[styles.tableHeading, styles.progressQuantity]}>Khối lượng</Text>
                    <Text numberOfLines={1} style={[styles.tableHeading, styles.progressRecorder]}>Người ghi</Text>
                  </View>
                  {task.progressUpdates.length === 0 ? <Text style={styles.emptyTable}>Chưa có lần cập nhật tiến độ.</Text> : task.progressUpdates.map((update) => (
                    <View key={update.id} style={styles.tableRow}>
                      <Text numberOfLines={1} style={[styles.tableCell, styles.progressTime]}>{fmtDateTime(update.recordedAt)}</Text>
                      <View style={[styles.tableCellBlock, styles.progressStep]}>
                        <Text numberOfLines={1} style={styles.tableCell}>{PROGRESS_STEP_LABEL[update.step]}</Text>
                        {!update.applied ? <Text numberOfLines={1} style={styles.notApplied}>Không áp dụng</Text> : null}
                      </View>
                      <Text numberOfLines={1} style={[styles.tableCell, styles.progressQuantity]}>
                        {task.plannedQuantity !== null && task.unit
                          ? fmtQty(update.cumulativeQuantity, task.plannedQuantity, task.unit)
                          : update.quantityToday !== null ? `${fmtNumber(update.quantityToday)} ${task.unit ?? ''}` : '—'}
                      </Text>
                      <Text numberOfLines={1} style={[styles.tableCell, styles.progressRecorder]}>{update.recordedByName}</Text>
                    </View>
                  ))}
                </View>
              </TableScrollView>
              <Text style={styles.tableTitle}>Nhật ký</Text>
              <TableScrollView>
                <View style={styles.table}>
                  <View style={styles.tableHeader}>
                    <Text numberOfLines={1} style={[styles.tableHeading, styles.logDate]}>Ngày</Text>
                    <Text numberOfLines={1} style={[styles.tableHeading, styles.logContent]}>Nội dung</Text>
                    <Text numberOfLines={1} style={[styles.tableHeading, styles.logWorkers]}>Số người</Text>
                    <Text numberOfLines={1} style={[styles.tableHeading, styles.logRecorder]}>Người ghi</Text>
                  </View>
                  {task.dailyLogs.length === 0 ? <Text style={styles.emptyTable}>Chưa có nhật ký.</Text> : task.dailyLogs.map((log) => (
                    <View key={log.id} style={styles.tableRow}>
                      <Text numberOfLines={1} style={[styles.tableCell, styles.logDate]}>{fmtDate(log.logDate)}</Text>
                      <View style={[styles.tableCellBlock, styles.logContent]}>
                        <Text numberOfLines={1} style={styles.tableCell}>{log.content}</Text>
                        {!log.applied ? <Text numberOfLines={1} style={styles.notApplied}>Không áp dụng</Text> : null}
                          {log.correctsLogId !== null ? <Text numberOfLines={1} style={styles.notApplied}>Đính chính nhật ký #{log.correctsLogId}</Text> : null}
                          {log.applied && writeLogAction?.enabled ? <Pressable accessibilityRole="button" onPress={() => openLogDialog(log.id)} style={styles.logCorrectionButton}>
                            <Text style={styles.logCorrectionText}>Ghi đính chính</Text>
                          </Pressable> : null}
                      </View>
                      <Text numberOfLines={1} style={[styles.tableCell, styles.logWorkers]}>{log.workerCount ?? '—'}</Text>
                      <Text numberOfLines={1} style={[styles.tableCell, styles.logRecorder]}>{log.recordedByName}</Text>
                    </View>
                  ))}
                </View>
              </TableScrollView>
              </View> : null}

            {activeTab === 'ISSUES' ? <View style={styles.card}>
              <View style={styles.rowBetween}>
                <Text style={styles.sectionTitle}>Vướng mắc</Text>
                <Text style={styles.pendingPill}>{issueTotal}</Text>
              </View>
              {issuesQuery.error ? <Text style={styles.error}>{issuesQuery.error instanceof Error ? issuesQuery.error.message : 'Không tải được vướng mắc.'}</Text> : null}
              {issuesQuery.isLoading ? <Text style={styles.meta}>Đang tải vướng mắc…</Text> : null}
              {!issuesQuery.isLoading && issueRows.length === 0 ? <Text style={styles.meta}>Chưa có vướng mắc được ghi cho Công việc này.</Text> : issueRows.map((issue: IssueDto) => <View key={issue.id} style={styles.issueSummary}>
                <View style={styles.rowBetween}>
                  <Text style={styles.pendingPill}>{ISSUE_STATUS_LABEL[issue.status]}</Text>
                  {issue.isBlocking ? <Text style={styles.issueBlocking}>Chặn Công việc</Text> : null}
                </View>
                <Text style={styles.itemTitle}>{ISSUE_CATEGORY_LABEL[issue.category]} · {ISSUE_LEVEL_LABEL[issue.level]}</Text>
                <Text style={styles.meta}>{issue.content}</Text>
                <Text style={styles.meta}>Người ghi: {issue.reporterName} · {fmtDateTime(issue.recordedAt)}</Text>
              </View>)}
              <View style={styles.dialogActions}>
                <Button kind="secondary" label="Mở danh sách vướng mắc" onPress={() => router.push(`/web/p/${projectId}/issues?taskId=${task.id}` as never)} />
                {createIssueAction ? <Button label="Ghi vướng mắc" disabled={!createIssueAction.enabled} onPress={() => router.push(`/web/p/${projectId}/issues?taskId=${task.id}&create=1` as never)} /> : null}
              </View>
            </View> : null}

              {activeTab === 'REVIEW' ? <View style={styles.card}>
            <View style={styles.rowBetween}>
              <Text style={styles.sectionTitle}>Yêu cầu xem xét</Text>
              {task.pendingReview ? <Text style={styles.pendingPill}>Chờ xét</Text> : null}
            </View>
            {task.pendingReview ? <>
              <Info label="Lý do" value={REVIEW_REASON_LABEL[task.pendingReview.reasonCode]} />
              <Info label="Đề xuất" value={task.pendingReview.proposal ? REVIEW_PROPOSAL_LABEL[task.pendingReview.proposal] : 'Chưa nêu'} />
              <Info label="Ghi chú" value={task.pendingReview.note ?? 'Không có ghi chú'} />
              <Info label="Gửi lúc" value={fmtDateTime(task.pendingReview.requestedAt)} />
              <Button kind="secondary" label="Mở yêu cầu xem xét" onPress={() => router.push(`/web/p/${projectId}/review-requests?taskId=${task.id}` as never)} />
            </> : <Text style={styles.meta}>Không có yêu cầu đang chờ xét.</Text>}
            </View> : null}

              {activeTab === 'REVIEW' && task.exceptions.length > 0 ? <View style={styles.card}>
              <Text style={styles.sectionTitle}>Xem xét, ngoại lệ</Text>
              {task.exceptions.map((exception) => <View key={exception.id} style={styles.exceptionBlock}>
                <View style={styles.rowBetween}>
                  <Text style={styles.pendingPill}>{EXCEPTION_STATUS_LABEL[exception.status]}</Text>
                  <Text style={styles.meta}>Gửi {fmtDateTime(exception.requestedAt)}</Text>
                </View>
                <Info label="Người gửi" value={exception.requestedByName} />
                <Info label="Lý do" value={exception.reason} />
                <Info label="Rủi ro" value={exception.risk} />
                <Info label="Biện pháp giảm thiểu" value={exception.mitigation} />
                <View style={styles.exceptionList}>
                  <Text style={styles.label}>Điều kiện xin ngoại lệ</Text>
                  {exception.items.map((item, index) => <Text key={`${item.kind}-${item.refId}-${index}`} style={styles.meta}>• {item.description}</Text>)}
                </View>
                <View style={styles.exceptionBlockers}>
                  <Text style={styles.label}>Vẫn chặn, không miễn được</Text>
                  {exception.stillBlocking.length === 0 ? <Text style={styles.meta}>Không còn điều kiện chặn nào khác.</Text> : exception.stillBlocking.map((blocker, index) => <Text key={`${blocker.kind}-${blocker.refId}-${index}`} style={styles.notice}>• {blocker.description}</Text>)}
                </View>
                {exception.status === EXCEPTION_STATUSES[0] && exceptionAction?.enabled ? <View style={styles.dialogActions}>
                  <Button kind="secondary" label={exceptionDecisionLabels[1] ?? 'Không duyệt'} onPress={() => { setExceptionNote(''); setExceptionDecision({ id: exception.id, approve: false }); }} />
                  <Button label={exceptionDecisionLabels[0] ?? 'Duyệt'} onPress={() => { setExceptionNote(''); setExceptionDecision({ id: exception.id, approve: true }); }} />
                </View> : <Info label="Quyết định" value={`${exception.decidedByName ?? '—'} · ${exception.decidedAt ? fmtDateTime(exception.decidedAt) : '—'} · ${exception.decisionNote || 'Không có ý kiến'}`} />}
              </View>)}
            </View> : null}

            {activeTab === 'HISTORY' ? <View style={styles.card}>
                <View style={styles.rowBetween}>
                  <Text style={styles.sectionTitle}>Lịch sử</Text>
                  <Button kind="secondary" size="compact" label="Truy vết đầy đủ" onPress={() => router.push(`/web/p/${task.projectId}/trace?taskId=${task.id}` as never)} />
                </View>
              {timelineQuery.isLoading ? <ActivityIndicator color={color.primary} /> : null}
              {timelineQuery.error ? <Text accessibilityRole="alert" style={styles.error}>{timelineQuery.error instanceof Error ? timelineQuery.error.message : 'Không tải được lịch sử Công việc.'}</Text> : null}
                {!timelineQuery.isLoading && timelineItems.length === 0 ? <Text style={styles.meta}>Chưa có hoạt động được ghi nhận.</Text> : timelineItems.map((item, index) => {
                  const content = <>
                    <Text style={styles.itemTitle}>{item.title}</Text>
                    <Text style={styles.meta}>{fmtDateTime(item.at)} · {item.actorName}{item.actorRole ? ` · ${item.actorRole}` : ''}</Text>
                    {item.reason ? <Text style={styles.meta}>{item.reason}</Text> : null}
                  </>;
                  return item.kind === 'INSPECTION' && item.refId !== null
                    ? <Pressable key={`${item.kind}-${item.refId}-${item.at}-${index}`} accessibilityRole="link" onPress={() => router.push(`/web/p/${task.projectId}/trace?taskId=${task.id}&inspectionId=${item.refId}` as never)} style={styles.timelineItem}>{content}</Pressable>
                    : <View key={`${item.kind}-${item.refId}-${item.at}-${index}`} style={styles.timelineItem}>{content}</View>;
                })}
            </View> : null}
          </View>
          </View>
          </View>
        </View>

      <Modal transparent visible={revokeOpen} animationType="fade" onRequestClose={() => setRevokeOpen(false)}>
        <View style={styles.overlay}>
          <View style={styles.dialog}>
            <Text style={styles.dialogTitle}>Thu hồi Công việc {task.code}</Text>
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Lý do thu hồi *</Text>
              <TextInput value={reason} onChangeText={setReason} multiline placeholder="Nhập lý do" style={styles.textArea} />
              </View>
              <Text style={styles.label}>Sau khi thu hồi</Text>
              <View style={styles.revokeChoices}>
                <Pressable
                  accessibilityRole="radio"
                  accessibilityState={{ checked: !reassignImmediately }}
                  onPress={() => { setReassignImmediately(false); setNewCrewId(''); }}
                  style={[styles.revokeChoice, !reassignImmediately && styles.revokeChoiceSelected]}
                >
                  <Text style={[styles.revokeChoiceText, !reassignImmediately && styles.revokeChoiceTextSelected]}>Để Chưa phân tổ</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="radio"
                  accessibilityState={{ checked: reassignImmediately }}
                  onPress={() => setReassignImmediately(true)}
                  style={[styles.revokeChoice, reassignImmediately && styles.revokeChoiceSelected]}
                >
                  <Text style={[styles.revokeChoiceText, reassignImmediately && styles.revokeChoiceTextSelected]}>Giao ngay cho Tổ khác</Text>
                </Pressable>
              </View>
              <SelectField label="Tổ mới" value={newCrewId} options={crewOptions} onChange={setNewCrewId} placeholder="Chọn khi giao ngay" disabled={!reassignImmediately} style={styles.crewSelect} />
              {reassignImmediately && loadQuery.error ? <Text style={styles.error}>{loadQuery.error instanceof Error ? loadQuery.error.message : 'Không tải được danh sách Tổ.'}</Text> : null}
              <Text style={styles.dialogDescription}>{`Sau khi thu hồi, yêu cầu xem xét, ngoại lệ đang chờ và yêu cầu kiểm đang chờ chuyển Đã rút; ngoại lệ đã duyệt hết hiệu lực. Kết quả điều kiện bắt đầu được rà lại, mốc kiểm trước thi công đã Đạt được giữ nguyên. Vướng mắc cấp Trong Tổ được chuyển lên cấp Điều phối. Lịch sử Tổ cũ và các lần kiểm được giữ nguyên. Tổ trưởng ${task.assignment?.leaderName ?? 'Tổ cũ'} nhận thông báo. ${reassignImmediately
                ? `Công việc được giao cho Tổ mới và chuyển sang ${TASK_STATUS_LABEL.AWAITING_ACCEPTANCE}.`
                : `Công việc chuyển về ${TASK_STATUS_LABEL.UNASSIGNED}.`}`}</Text>
            <View style={styles.dialogActions}>
              <Button kind="secondary" label="Quay lại" onPress={() => setRevokeOpen(false)} />
                <Button label="Xác nhận" disabled={!reason.trim() || (reassignImmediately && (!newCrewId || loadQuery.isLoading)) || revoke.isPending} onPress={() => void submitRevoke()} />
          </View>
          </View>
        </View>
      </Modal>
        <Modal transparent visible={exceptionDecision !== null} animationType="fade" onRequestClose={() => setExceptionDecision(null)}>
          <View style={styles.overlay}>
            <View style={styles.dialog}>
              <Text style={styles.dialogTitle}>{exceptionDecision?.approve ? 'Duyệt yêu cầu ngoại lệ?' : 'Không duyệt yêu cầu ngoại lệ?'}</Text>
              <Text style={styles.dialogDescription}>{exceptionDecision?.approve ? 'Các điều kiện được duyệt sẽ được miễn; những điều kiện khác vẫn chặn việc bắt đầu.' : 'Yêu cầu bị từ chối và các điều kiện vẫn chặn việc bắt đầu.'}</Text>
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>{exceptionDecision?.approve ? 'Ý kiến (không bắt buộc)' : 'Ý kiến khi Không duyệt *'}</Text>
                <TextInput value={exceptionNote} onChangeText={setExceptionNote} multiline maxLength={4000} placeholder={exceptionDecision?.approve ? 'Nhập ý kiến nếu cần' : 'Nêu lý do Không duyệt'} style={styles.textArea} />
              </View>
              <View style={styles.dialogActions}>
                <Button kind="secondary" label="Quay lại" onPress={() => setExceptionDecision(null)} />
                <Button label="Xác nhận" disabled={exceptionDecision?.approve === false && !exceptionNote.trim() || decideException.isPending} onPress={() => void submitExceptionDecision()} />
              </View>
            </View>
          </View>
        </Modal>
        <Modal transparent visible={changePlanOpen} animationType="fade" onRequestClose={() => setChangePlanOpen(false)}>
          <View style={styles.overlay}>
            <View style={[styles.dialog, styles.changePlanDialog]}>
                    <Text style={styles.dialogTitle}>Đổi lịch, hạn, nội dung {task.code}</Text>
              <ScrollView style={styles.changePlanScroll} contentContainerStyle={styles.changePlanFields} keyboardShouldPersistTaps="handled">
                  <View style={[styles.changePlanDateRow, narrow && styles.changePlanDateRowNarrow]}>
                    <DateField label="Ngày bắt đầu" required value={changePlanValues.plannedStartDate} onChangeText={(value) => updateChangePlanValue('plannedStartDate', value)} placeholder="dd/mm/yyyy" size="compact" error={changePlanStartError || changePlanErrors.plannedStartDate} style={styles.planDateField} />
                    <DateField label="Hạn" required value={changePlanValues.dueDate} onChangeText={(value) => updateChangePlanValue('dueDate', value)} placeholder="dd/mm/yyyy" size="compact" error={changePlanDueError || changePlanErrors.dueDate} style={styles.planDateField} />
                  </View>
                  <Field label="Nội dung" value={changePlanValues.description} onChangeText={(value) => updateChangePlanValue('description', value)} multiline maxLength={4000} style={styles.planDescription} />
                  <Field label="Lý do" required value={changePlanValues.reason} onChangeText={(value) => updateChangePlanValue('reason', value)} error={!changePlanValues.reason.trim() ? 'Nhập lý do điều chỉnh.' : changePlanErrors.reason} multiline maxLength={1000} style={styles.planDescription} />
                    {task.assignment?.leaderName ? <Text style={styles.dialogDescription}>Tổ trưởng {task.assignment.leaderName} nhận thông báo về thay đổi.</Text> : null}
                  <Pressable accessibilityRole="button" accessibilityState={{ expanded: showChangePlanDetails }} onPress={() => setShowChangePlanDetails((value) => !value)} style={styles.planMoreToggle}>
                      <Text style={styles.planMoreText}>{showChangePlanDetails ? 'Ẩn thông tin khác' : 'Hiện thêm thông tin khác'}</Text>
                    <Text style={styles.planMoreGlyph}>{showChangePlanDetails ? '−' : '+'}</Text>
                  </Pressable>
                  {showChangePlanDetails ? <>
                      <View style={styles.readOnlyPlanField}>
                        <Text style={styles.dialogDescription}>Khu vực và Loại công việc không thể đổi sau khi đã giao; cần đổi thì hủy và lập Công việc mới.</Text>
                        <Text style={styles.infoValue}>{task.areaCode} {task.areaName} · {task.workTypeCode} {task.workTypeName} · Danh mục v{task.catalogVersionNo}</Text>
                      </View>
                    <Field label="Tên Công việc" required value={changePlanValues.name} onChangeText={(value) => updateChangePlanValue('name', value)} error={changePlanErrors.name} maxLength={200} />
                    <View style={[styles.changePlanDateRow, narrow && styles.changePlanDateRowNarrow]}>
                      <Field label="Khối lượng dự kiến" value={changePlanValues.plannedQuantity} onChangeText={(value) => updateChangePlanValue('plannedQuantity', value)} error={changePlanErrors.plannedQuantity} keyboardType="decimal-pad" maxLength={24} />
                      {hasProgressUpdates
                        ? <Field label="Đơn vị" value={changePlanValues.unit} editable={false} style={styles.input} />
                        : <SelectField label="Đơn vị" required={Boolean(changePlanValues.plannedQuantity.trim())} value={changePlanValues.unit} options={unitOptions} onChange={(value) => updateChangePlanValue('unit', value)} error={changePlanErrors.unit} style={styles.planDateField} />}
                    </View>
                    {hasProgressUpdates ? <Text style={styles.dialogDescription}>Đơn vị không đổi được sau khi đã có cập nhật tiến độ.</Text> : null}
                    <Field label="Yêu cầu kỹ thuật" value={changePlanValues.technicalRequirements} onChangeText={(value) => updateChangePlanValue('technicalRequirements', value)} multiline maxLength={4000} style={styles.planDescription} />
                    <Field label="Tài liệu tham chiếu" value={changePlanValues.referenceDocuments} onChangeText={(value) => updateChangePlanValue('referenceDocuments', value)} multiline maxLength={4000} style={styles.planDescription} />
                  </> : null}
              </ScrollView>
              {changePlanMessage ? <Text accessibilityRole="alert" style={styles.error}>{changePlanMessage}</Text> : null}
              <View style={styles.dialogActions}>
                <Button kind="secondary" label="Quay lại" onPress={() => setChangePlanOpen(false)} />
                  <Button label={changePlan.isPending ? 'Đang lưu…' : 'Xác nhận'} disabled={!changePlanValues.reason.trim() || Object.keys(changePlanFields).length === 0 || changePlanHasDateError || changePlan.isPending} onPress={() => void submitChangePlan()} />
              </View>
            </View>
          </View>
        </Modal>
        <Modal transparent visible={otherActionsOpen} animationType="fade" onRequestClose={() => setOtherActionsOpen(false)}>
            <View style={styles.overlay}>
              <View style={styles.dialog}>
                <Text style={styles.dialogTitle}>Thao tác khác · {task.code}</Text>
                {createIssueAction ? <Button kind="secondary" label={createIssueAction.label} disabled={!createIssueAction.enabled} onPress={() => { setOtherActionsOpen(false); router.push(`/web/p/${projectId}/issues?taskId=${task.id}&create=1` as never); }} /> : null}
                {writeLogAction ? <Button kind="secondary" label={writeLogAction.label} disabled={!writeLogAction.enabled} onPress={() => { setOtherActionsOpen(false); openLogDialog(); }} /> : null}
                {reviewAction ? <Button kind="secondary" label={reviewAction.label} disabled={!reviewAction.enabled} onPress={() => { setOtherActionsOpen(false); router.push(`/web/p/${projectId}/review-requests?taskId=${task.id}` as never); }} /> : null}
                {revokeAction ? <Button kind="secondary" label={revokeAction.label} disabled={!revokeAction.enabled} onPress={() => { setOtherActionsOpen(false); setReason(''); setNewCrewId(''); setReassignImmediately(false); setRevokeOpen(true); }} /> : null}
                  {changePlanAction ? <Button kind="secondary" label={changePlanAction.label} disabled={!changePlanAction.enabled || changePlan.isPending} onPress={() => { setOtherActionsOpen(false); openChangePlan(); }} /> : null}
                    {suspendAction ? <Button kind="secondary" label={suspendAction.label} disabled={!suspendAction.enabled || suspendTask.isPending} onPress={() => { setOtherActionsOpen(false); setSuspendReason(''); setSuspendMessage(null); setSuspendOpen(true); }} /> : null}
                    {resumeAction ? <Button kind="secondary" label={resumeAction.label} disabled={!resumeAction.enabled || resumeTask.isPending} onPress={() => { setOtherActionsOpen(false); setResumeOpen(true); }} /> : null}
                      {cancelAction ? <Button kind="secondary" label={cancelAction.label} disabled={!cancelAction.enabled || cancelTask.isPending} onPress={() => { setOtherActionsOpen(false); setCancelReason(''); setCancelMessage(null); setCancelOpen(true); }} /> : null}
                      {!createIssueAction && !writeLogAction && !reviewAction && !revokeAction && !changePlanAction && !suspendAction && !resumeAction && !cancelAction ? <Text style={styles.meta}>Không có thao tác bổ sung.</Text> : null}
                <View style={styles.dialogActions}><Button kind="secondary" label="Đóng" onPress={() => setOtherActionsOpen(false)} /></View>
              </View>
            </View>
          </Modal>
          <Modal transparent visible={suspendOpen} animationType="fade" onRequestClose={() => setSuspendOpen(false)}>
            <View style={styles.overlay}>
                <View style={[styles.dialog, styles.suspendDialog]}>
                  <Text style={styles.dialogTitle}>{suspendAction?.label} {task.code}?</Text>
                    <Text style={styles.dialogDescription}>Công việc dừng đến khi Tiếp tục; số ngày dừng được cộng vào hạn.{task.assignment?.leaderName ? ` Tổ trưởng ${task.assignment.leaderName} nhận thông báo bằng ứng dụng.` : ''}</Text>
                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>Lý do *</Text>
                    <TextInput accessibilityLabel="Lý do tạm dừng" value={suspendReason} onChangeText={setSuspendReason} multiline maxLength={1000} placeholder="Nhập lý do" style={[styles.textArea, styles.suspendReasonArea]} />
                </View>
                {suspendMessage ? <Text accessibilityRole="alert" style={styles.error}>{suspendMessage}</Text> : null}
                <View style={styles.dialogActions}>
                  <Button kind="secondary" label="Quay lại" onPress={() => setSuspendOpen(false)} />
                  <Button label={suspendTask.isPending ? 'Đang lưu…' : 'Xác nhận'} disabled={!suspendReason.trim() || suspendTask.isPending} onPress={() => void submitSuspend()} />
                </View>
              </View>
            </View>
          </Modal>
          <Modal transparent visible={resumeOpen} animationType="fade" onRequestClose={() => setResumeOpen(false)}>
            <View style={styles.overlay}>
              <View style={styles.dialog}>
                  <Text style={styles.dialogTitle}>{resumeAction?.label} {task.code}?</Text>
                <Text style={styles.dialogDescription}>Công việc trở về trạng thái trước khi dừng; số ngày dừng được cộng vào hạn hiệu lực.</Text>
                {task.points.some((point) => point.inspections.some((inspection) => inspection.applyStatus === 'HELD'))
                  ? <Text style={styles.dialogDescription}>Kết quả kiểm gửi lên trong lúc dừng sẽ được áp dụng khi tiếp tục.</Text>
                  : null}
                <View style={styles.dialogActions}>
                  <Button kind="secondary" label="Quay lại" onPress={() => setResumeOpen(false)} />
                  <Button label={resumeTask.isPending ? 'Đang xử lý…' : resumeAction?.label ?? 'Tiếp tục'} disabled={resumeTask.isPending} onPress={() => void submitResume()} />
                </View>
              </View>
            </View>
          </Modal>
            <Modal transparent visible={cancelOpen} animationType="fade" onRequestClose={() => setCancelOpen(false)}>
              <View style={styles.overlay}>
                <View style={[styles.dialog, styles.cancelDialog]}>
                  <Text style={styles.dialogTitle}>{`${cancelActionLabel} ${task.code}?`}</Text>
                  <Text style={styles.cancelDescription}>{`Công việc chuyển sang ${TASK_STATUS_LABEL.CANCELLED} và không làm tiếp được. Lịch sử, các lần kiểm, ảnh và vướng mắc được giữ nguyên để truy vết; yêu cầu xem xét và ngoại lệ đang chờ tự chuyển Đã rút.`}</Text>
                  {dependentsQuery.isLoading ? <ActivityIndicator color={color.primary} /> : null}
                  {dependentsQuery.error ? <View style={styles.dependentError}>
                    <Text accessibilityRole="alert" style={styles.error}>{dependentsQuery.error instanceof Error ? dependentsQuery.error.message : 'Không tải được danh sách Công việc phụ thuộc.'}</Text>
                    <Button size="compact" kind="secondary" label="Tải lại" onPress={() => void dependentsQuery.refetch()} />
                  </View> : null}
                  {!dependentsQuery.isLoading && !dependentsQuery.error && parsedDependents.success ? dependentRows.length > 0 ? <View style={styles.cancelDependentList}>
                    <Text style={styles.cancelDescription}>{`Công việc nhận ${task.code} làm việc tiền nhiệm:`}</Text>
                    {dependentRows.map((dependent) => <Text key={dependent.id} style={styles.body}>{dependent.code} {dependent.name}</Text>)}
                    <Text style={styles.cancelDescription}>Điều phối viên phụ trách được báo để khai báo lại việc tiền nhiệm.</Text>
                  </View> : <Text style={styles.cancelDescription}>Không có Công việc nhận Công việc này làm việc tiền nhiệm.</Text> : null}
                  <View style={styles.fieldGroup}>
                    <Text style={styles.label}>Lý do *</Text>
                    <TextInput accessibilityLabel="Lý do hủy Công việc" value={cancelReason} onChangeText={setCancelReason} multiline maxLength={1000} placeholder="Nhập lý do" textAlignVertical="top" style={[styles.textArea, styles.cancelReasonArea]} />
                  </View>
                  {cancelMessage ? <Text accessibilityRole="alert" style={styles.error}>{cancelMessage}</Text> : null}
                  <View style={[styles.dialogActions, styles.cancelDialogActions]}>
                    <Button size="compact" style={styles.cancelActionButton} kind="secondary" label="Quay lại" onPress={() => setCancelOpen(false)} />
                    <Button size="compact" style={styles.cancelActionButton} label={cancelTask.isPending ? 'Đang xử lý…' : 'Xác nhận'} disabled={!cancelReason.trim() || cancelTask.isPending || dependentsQuery.isLoading || Boolean(dependentsQuery.error) || !parsedDependents.success} onPress={() => void submitCancel()} />
                  </View>
                </View>
              </View>
            </Modal>
              <Modal transparent visible={reopenOpen} animationType="fade" onRequestClose={() => setReopenOpen(false)}>
                <View style={styles.overlay}>
                  <View style={[styles.dialog, styles.reopenDialog]}>
                    <Text style={styles.dialogTitle}>{`Mở lại ${task.code}?`}</Text>
                    <Text style={styles.reopenDescription}>
                      {`Công việc chuyển sang ${TASK_STATUS_LABEL.CONSTRUCTION_DONE}, vẫn giữ ${task.assignment?.crewName ?? 'Tổ cũ'}. Mốc Kiểm sau thi công vào hàng chờ của QC với loại Kiểm lại; các lần kiểm và báo cáo cấp tổ cũ giữ nguyên.`}
                    </Text>
                    {dependentsQuery.isLoading || dependentsQuery.isFetching ? <ActivityIndicator color={color.primary} /> : null}
                    {dependentsQuery.error ? <View style={styles.dependentError}>
                      <Text accessibilityRole="alert" style={styles.error}>{dependentsQuery.error instanceof Error ? dependentsQuery.error.message : 'Không tải được danh sách Công việc phụ thuộc.'}</Text>
                      <Button size="compact" kind="secondary" label="Tải lại" onPress={() => void dependentsQuery.refetch()} />
                    </View> : null}
                    {!dependentsQuery.isLoading && !dependentsQuery.isFetching && !dependentsQuery.error && parsedDependents.success ? <>
                      <Text style={styles.reopenDescription}>
                        {`Công việc phụ thuộc chưa bắt đầu sẽ bị chặn đến khi ${task.code} Hoàn tất lần nữa: ${notStartedDependents.length > 0 ? notStartedDependents.map((dependent) => `${dependent.code} ${dependent.name}`).join(', ') : 'không có'}.`}
                      </Text>
                      <Text style={styles.reopenDescription}>QC và Điều phối viên phụ trách khu vực nhận thông báo.</Text>
                    </> : null}
                    <SelectField
                      label="Loại lý do *"
                      value={reopenReasonType}
                      options={REOPEN_REASON_TYPES.map((reasonType) => ({ value: reasonType, label: REOPEN_REASON_LABEL[reasonType] }))}
                      onChange={(value) => setReopenReasonType(value as ReopenReasonType)}
                    />
                    <View style={styles.fieldGroup}>
                      <Text style={styles.label}>Mô tả *</Text>
                      <TextInput
                        accessibilityLabel="Mô tả lý do mở lại"
                        value={reopenDescription}
                        onChangeText={setReopenDescription}
                        multiline
                        maxLength={4000}
                        placeholder="Nhập mô tả"
                        textAlignVertical="top"
                        style={[styles.textArea, styles.reopenDescriptionInput]}
                      />
                    </View>
                    {reopenMessage ? <Text accessibilityRole="alert" style={styles.error}>{reopenMessage}</Text> : null}
                    <View style={styles.reopenDialogActions}>
                      <Button size="compact" kind="secondary" label="Quay lại" onPress={() => setReopenOpen(false)} />
                      <Button
                        size="compact"
                        label={reopenTask.isPending ? 'Đang mở lại…' : 'Mở lại'}
                        disabled={!reopenDescription.trim() || reopenTask.isPending || dependentsQuery.isLoading || dependentsQuery.isFetching || Boolean(dependentsQuery.error) || !parsedDependents.success}
                        onPress={() => void submitReopen()}
                      />
                    </View>
                  </View>
                </View>
              </Modal>
            <Modal transparent visible={completeConfirmOpen} animationType="fade" onRequestClose={() => setCompleteConfirmOpen(false)}>
              <View style={styles.overlay}>
                <View style={[styles.dialog, styles.completionDialog]}>
                  <Text style={styles.dialogTitle}>{`Xác nhận Hoàn tất ${task.code}?`}</Text>
                  <Text style={styles.dialogDescription}>
                    {`Công việc chuyển sang Hoàn tất${task.assignment?.leaderName ? `; Tổ trưởng ${task.assignment.leaderName} nhận thông báo` : '; Tổ trưởng nhận thông báo'}. Các Công việc phụ thuộc đã đủ việc tiền nhiệm Hoàn tất được báo để bắt đầu khi đủ các điều kiện khác.`}
                  </Text>
                  <View style={[styles.dialogActions, styles.completionDialogActions]}>
                      <Button size="compact" style={styles.completionButton} kind="secondary" label="Quay lại" onPress={() => setCompleteConfirmOpen(false)} />
                      <Button size="compact" style={styles.completionButton} label={confirmComplete.isPending ? 'Đang xử lý…' : 'Xác nhận'} disabled={confirmComplete.isPending} onPress={() => void submitConfirmComplete()} />
                  </View>
                </View>
              </View>
            </Modal>
            <Modal transparent visible={completeRefusal !== null} animationType="fade" onRequestClose={() => setCompleteRefusal(null)}>
              <View style={styles.overlay}>
                <View style={[styles.dialog, styles.completeBlockerDialog]}>
                  <Text style={styles.completeBlockerTitle}>{`Chưa xác nhận Hoàn tất được ${task.code}`}</Text>
                  <Text style={styles.dialogDescription}>{completeRefusal?.message ?? ''}</Text>
                  {completeRefusal?.blockers.map((blocker, index) => <View key={`${blocker.kind}-${blocker.refId ?? index}`} style={styles.completeBlockerRow}>
                    <Text style={styles.completeBlockerText}>{blocker.description}</Text>
                    {blocker.screen === 'MH-W19' ? <Pressable accessibilityRole="link" onPress={() => {
                      setCompleteRefusal(null);
                      router.push(`/web/p/${projectId}/issues?taskId=${task.id}` as never);
                    }}><Text style={styles.completeBlockerLink}>Mở ›</Text></Pressable> : null}
                  </View>)}
                  {completeRefusal?.blockers.some((blocker) => blocker.todo) ? <Text style={styles.dialogDescription}>{`Việc cần làm: ${completeBlockerTodos(completeRefusal.blockers).join('; ')}.`}</Text> : null}
                  <View style={[styles.dialogActions, styles.completionDialogActions]}>
                      <Button size="compact" style={styles.completionButton} kind="secondary" label="Quay lại" onPress={() => setCompleteRefusal(null)} />
                  </View>
                </View>
              </View>
            </Modal>
          <Modal transparent visible={revisionOpen} animationType="fade" onRequestClose={() => setRevisionOpen(false)}>
            <View style={styles.overlay}>
                <View style={[styles.dialog, styles.completionDialog]}>
                  <Text style={styles.dialogTitle}>{`Yêu cầu xem lại báo cáo cấp tổ ${task.code}?`}</Text>
                  <Text style={styles.dialogDescription}>{`Công việc trở về Đạt. Tổ trưởng ${task.assignment?.leaderName ?? ''} nhận thông báo kèm lý do và gửi lại báo cáo cấp tổ.`}</Text>
                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>Lý do *</Text>
                    <TextInput value={revisionReason} onChangeText={setRevisionReason} multiline maxLength={4000} placeholder="Nhập lý do" style={[styles.textArea, styles.revisionInput]} />
                </View>
                  <View style={[styles.dialogActions, styles.completionDialogActions]}>
                      <Button size="compact" style={styles.completionButton} kind="secondary" label="Quay lại" onPress={() => setRevisionOpen(false)} />
                      <Button size="compact" style={styles.completionButton} label={requestRevision.isPending ? 'Đang gửi…' : 'Xác nhận'} disabled={!revisionReason.trim() || requestRevision.isPending} onPress={() => void submitRevisionRequest()} />
                </View>
              </View>
            </View>
          </Modal>
          <Modal transparent visible={supplementaryOpen} animationType="fade" onRequestClose={() => setSupplementaryOpen(false)}>
            <View style={styles.overlay}>
                <View style={[styles.dialog, styles.supplementaryDialog]}>
                  <Text style={styles.dialogTitle}>{`Yêu cầu kiểm bổ sung ${task.code}`}</Text>
                  <SelectField label="Mốc kiểm *" value={supplementaryPointId} options={supplementaryPoints.map((point) => ({ value: String(point.id), label: point.name }))} onChange={setSupplementaryPointId} placeholder="Chọn mốc kiểm sau thi công" />
                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>Ghi chú (không bắt buộc)</Text>
                    <TextInput value={supplementaryNote} onChangeText={setSupplementaryNote} multiline maxLength={255} placeholder="Nhập ghi chú" style={[styles.textArea, styles.supplementaryNote]} />
                </View>
                  <Text style={styles.dialogDescription}>Mốc vào lại hàng chờ của QC, đánh dấu Kiểm bổ sung. Trạng thái Công việc giữ nguyên.</Text>
                <View style={styles.dialogActions}>
                    <Button size="compact" kind="secondary" label="Quay lại" onPress={() => setSupplementaryOpen(false)} />
                      <Button size="compact" label={requestSupplementary.isPending ? 'Đang gửi…' : 'Xác nhận'} disabled={!supplementaryPointId || requestSupplementary.isPending} onPress={() => void submitSupplementaryRequest()} />
                </View>
              </View>
            </View>
          </Modal>
        <Modal transparent visible={logDialogOpen} animationType="fade" onRequestClose={() => setLogDialogOpen(false)}>
          <View style={styles.overlay}>
            <View style={[styles.dialog, styles.dailyLogDialog]}>
              <Text style={styles.dialogTitle}>{correctsLogId === null ? `Ghi nhật ký ${task.code}` : `Ghi đính chính ${task.code}`}</Text>
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Ngày ghi</Text>
                <View style={styles.readOnlyLogDate}><Text style={styles.infoValue}>{todayVietnamLabel()} (tự ghi)</Text><Text style={styles.meta}>Khóa</Text></View>
              </View>
              {correctsLogId !== null ? <View style={styles.sourceLog}>
                <Text style={styles.label}>Dòng gốc · giữ nguyên</Text>
                {originalLog ? <>
                  <Text style={styles.meta}>{fmtDate(originalLog.logDate)} · {originalLog.recordedByName} · {fmtDateTime(originalLog.recordedAt)}</Text>
                  <Text style={styles.sourceLogText}>{originalLog.content}</Text>
                </> : <Text style={styles.sourceLogText}>Không tìm thấy dòng nhật ký gốc.</Text>}
                </View> : null}
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>{correctsLogId === null ? 'Nội dung nhật ký *' : 'Nội dung đính chính *'}</Text>
                <TextInput
                  accessibilityLabel="Nội dung nhật ký"
                  nativeID="web-daily-log-content"
                  value={logContent}
                  onChangeText={setLogContent}
                  multiline
                  maxLength={4000}
                  placeholder="Mô tả công việc đã thực hiện"
                  textAlignVertical="top"
                  style={[styles.textArea, styles.dailyLogTextArea]}
                />
              </View>
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Số người làm (không bắt buộc)</Text>
                <TextInput accessibilityLabel="Số người làm" nativeID="web-daily-log-worker-count" value={logWorkerCount} onChangeText={setLogWorkerCount} keyboardType="number-pad" placeholder="Nhập số người" style={styles.dailyLogWorkers} />
              </View>
              <Text style={styles.dialogDescription}>Nhật ký đã ghi không thể sửa hoặc xóa. Nếu ghi sai, hãy tạo một dòng đính chính.</Text>
              {logMessage ? <Text accessibilityRole="alert" style={styles.error}>{logMessage}</Text> : null}
              <View style={styles.dialogActions}>
                <Button kind="secondary" label="Quay lại" onPress={() => setLogDialogOpen(false)} />
                <Button label={createLog.isPending ? 'Đang lưu…' : correctsLogId === null ? 'Ghi nhật ký' : 'Ghi đính chính'} disabled={!logContent.trim() || createLog.isPending} onPress={() => void submitLog()} />
              </View>
            </View>
          </View>
        </Modal>
          <Modal transparent visible={crewReportProxyOpen} animationType="fade" onRequestClose={() => setCrewReportProxyOpen(false)}>
            <View style={styles.overlay}>
              <View style={[styles.dialog, styles.crewReportDialog]}>
                <Text style={styles.dialogTitle}>Gửi báo cáo thay cho {task.assignment?.crewName ?? 'Tổ thực hiện'}</Text>
                <Text style={styles.crewReportNotice}>{`${task.assignment?.crewName ?? 'Tổ cũ'} đã rút khỏi dự án, không còn Tổ trưởng gửi báo cáo cấp tổ. Điều phối viên ghi rõ lý do gửi thay.`}</Text>
                {crewReportPrefillQuery.isLoading ? <ActivityIndicator color={color.primary} /> : null}
                {crewReportPrefillQuery.error ? <Text accessibilityRole="alert" style={styles.error}>Không tải được tóm tắt báo cáo cấp tổ.</Text> : null}
                {!crewReportPrefillQuery.isLoading && !crewReportPrefillQuery.error ? <ScrollView style={styles.crewReportDialogScroll} contentContainerStyle={styles.crewReportDialogContent} keyboardShouldPersistTaps="handled">
                  <View style={styles.fieldGroup}>
                      <Text style={styles.label}>Tóm tắt kết quả *</Text>
                    <TextInput value={crewReportSummary} onChangeText={setCrewReportSummary} multiline maxLength={4000} textAlignVertical="top" placeholder="Nhập tóm tắt kết quả" style={[styles.textArea, styles.crewReportSummaryInput]} />
                    <Text style={styles.dialogDescription}>Hệ thống điền sẵn, sửa được trước khi gửi.</Text>
                  </View>
                  <View style={styles.fieldGroup}>
                    <Text style={styles.label}>Tồn đọng *</Text>
                    <View style={styles.crewReportChoiceRow}>
                      <Pressable accessibilityRole="radio" accessibilityState={{ selected: !crewReportHasBacklog }} onPress={() => setCrewReportHasBacklog(false)} style={[styles.crewReportChoice, !crewReportHasBacklog && styles.crewReportChoiceSelected]}>
                        <Text style={[styles.crewReportChoiceText, !crewReportHasBacklog && styles.crewReportChoiceTextSelected]}>Không tồn đọng</Text>
                      </Pressable>
                      <Pressable accessibilityRole="radio" accessibilityState={{ selected: crewReportHasBacklog }} onPress={() => setCrewReportHasBacklog(true)} style={[styles.crewReportChoice, crewReportHasBacklog && styles.crewReportChoiceSelected]}>
                        <Text style={[styles.crewReportChoiceText, crewReportHasBacklog && styles.crewReportChoiceTextSelected]}>Còn tồn đọng</Text>
                      </Pressable>
                    </View>
                  </View>
                  {crewReportHasBacklog ? <View style={styles.fieldGroup}>
                    <Text style={styles.label}>Nội dung tồn đọng *</Text>
                    <TextInput value={crewReportBacklogNote} onChangeText={setCrewReportBacklogNote} multiline maxLength={4000} textAlignVertical="top" placeholder="Nhập nội dung tồn đọng" style={[styles.textArea, styles.crewReportSummaryInput]} />
                  </View> : null}
                  <View style={styles.fieldGroup}>
                    <Text style={styles.label}>Lý do gửi thay *</Text>
                    <TextInput value={crewReportProxyReason} onChangeText={setCrewReportProxyReason} maxLength={255} placeholder="Nhập lý do" style={[styles.input, styles.crewReportReasonInput]} />
                  </View>
                  {crewReportMessage ? <Text accessibilityRole="alert" style={styles.error}>{crewReportMessage}</Text> : null}
                </ScrollView> : null}
                <View style={styles.dialogActions}>
                  <Button size="compact" kind="secondary" label="Quay lại" onPress={() => setCrewReportProxyOpen(false)} />
                  <Button size="compact" label={submitCrewReport.isPending ? 'Đang gửi…' : 'Gửi báo cáo thay'} disabled={submitCrewReport.isPending || !parsedCrewReportPrefill.success || !crewReportSummary.trim() || (crewReportHasBacklog && !crewReportBacklogNote.trim()) || !crewReportProxyReason.trim()} onPress={() => void submitCrewReportProxy()} />
                </View>
              </View>
            </View>
          </Modal>
      <InspectionPhotoViewer
        visible={photoViewerInspectionId !== null}
        title={photoViewerDetail ? `Ảnh kiểm · ${photoViewerDetail.inspection.taskCode}` : 'Ảnh kiểm'}
        photos={photoViewerEntries}
        inspectorName={photoViewerDetail?.inspection.inspectorName ?? ''}
        token={token}
        channel="WEB"
        loading={photoViewerQuery.isLoading}
        onClose={() => setPhotoViewerInspectionId(null)}
      />
      {photoViewerQuery.error ? <Modal transparent visible animationType="fade" onRequestClose={() => setPhotoViewerInspectionId(null)}>
        <View style={styles.overlay}>
          <View style={styles.dialog}>
            <Text style={styles.dialogTitle}>Không xem được ảnh kiểm</Text>
            <Text accessibilityRole="alert" style={styles.error}>{photoViewerQuery.error instanceof Error ? photoViewerQuery.error.message : 'Không tải được ảnh kiểm của lần kiểm này.'}</Text>
            <View style={styles.dialogActions}>
              <Button size="compact" label="Đóng" onPress={() => setPhotoViewerInspectionId(null)} />
            </View>
          </View>
        </View>
      </Modal> : null}
    </ScrollView>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return <View style={styles.info}><Text style={styles.infoLabel}>{label}</Text><Text style={styles.infoValue}>{value}</Text></View>;
}

function completeBlockerMessage(blockers: readonly Blocker[], fallback: string): string {
  if (blockers.some((blocker) => blocker.kind === 'SELF_CONFIRM')) {
    return 'Bạn là Tổ trưởng của Tổ thực hiện; Điều phối viên khác cần xác nhận Hoàn tất.';
  }
  const issueCount = blockers.filter((blocker) => blocker.kind === 'OPEN_ISSUE').length;
  const supplementaryCount = blockers.filter((blocker) => blocker.kind === 'SUPPLEMENTARY_REQUEST').length;
  if (issueCount > 0 && supplementaryCount === 0) return `Còn ${issueCount} vướng mắc chưa đóng:`;
  if (supplementaryCount > 0 && issueCount === 0) return `Còn ${supplementaryCount} yêu cầu kiểm bổ sung chưa có kết quả:`;
  return blockers.length > 0 ? `Còn ${blockers.length} mục phải xử lý trước:` : fallback;
}

function completeBlockerTodos(blockers: readonly Blocker[]): string[] {
  return [...new Set(blockers.map((blocker) => blocker.todo).filter((todo): todo is string => Boolean(todo)))];
}

function todayVietnamLabel(): string {
  return new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
}

function emptyChangePlanValues(): ChangePlanValues {
  return {
    name: '',
    description: '',
    plannedStartDate: '',
    dueDate: '',
    plannedQuantity: '',
    unit: '',
    technicalRequirements: '',
    referenceDocuments: '',
    reason: '',
  };
}

function toIsoPlanDate(value: string): string | null {
  const trimmed = value.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  const dmy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);
  const year = iso ? Number(iso[1]) : dmy ? Number(dmy[3]) : NaN;
  const month = iso ? Number(iso[2]) : dmy ? Number(dmy[2]) : NaN;
  const day = iso ? Number(iso[3]) : dmy ? Number(dmy[1]) : NaN;
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function getChangePlanFields(task: TaskDetailDto, values: ChangePlanValues): ChangePlanFields {
  const changes: ChangePlanFields = {};
  const name = values.name.trim();
  const description = values.description.trim();
  const unit = values.unit.trim();
  const technicalRequirements = values.technicalRequirements.trim();
  const referenceDocuments = values.referenceDocuments.trim();
  const plannedStartDate = toIsoPlanDate(values.plannedStartDate);
  const dueDate = toIsoPlanDate(values.dueDate);
  const quantityText = values.plannedQuantity.trim();
  const plannedQuantity = quantityText ? Number(quantityText.replace(',', '.')) : null;

  if (name !== task.name) changes.name = name;
  if (description !== (task.description ?? '')) changes.description = description;
  if (plannedStartDate && plannedStartDate !== task.plannedStartDate) changes.plannedStartDate = plannedStartDate;
  if (dueDate && dueDate !== task.dueDate) changes.dueDate = dueDate;
  if (plannedQuantity !== null && Number.isFinite(plannedQuantity) && plannedQuantity !== task.plannedQuantity) {
    changes.plannedQuantity = plannedQuantity;
  }
  if (unit !== (task.unit ?? '')) changes.unit = unit;
  if (technicalRequirements !== (task.technicalRequirements ?? '')) changes.technicalRequirements = technicalRequirements;
  if (referenceDocuments !== (task.referenceDocuments ?? '')) changes.referenceDocuments = referenceDocuments;
  return changes;
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, gap: 16, paddingBottom: 24, backgroundColor: color.bg },
    headerActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-start', gap: 8 },
    headerActionsNarrow: { flexDirection: 'column', alignItems: 'stretch' },
    workspace: { flexDirection: 'row', alignItems: 'stretch' },
    workspaceNarrow: { flexDirection: 'column' },
    taskListPanel: { width: '50%', minWidth: 0, gap: 10 },
    taskListPanelNarrow: { width: '100%', minWidth: 0, maxWidth: '100%' },
    taskListHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, paddingBottom: 6 },
      pagination: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingTop: 4 },
      pageSummary: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
      pageControls: { flexDirection: 'row', alignItems: 'center', gap: 12 },
      pageControlText: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
      pageControlDisabled: { color: '#A3A3A3' },
      pageNumber: { textAlign: 'center', color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
      panelTitle: { color: color.text, fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '600' },
    detailPanel: { width: '50%', minWidth: 0, gap: 16, paddingLeft: 24, borderLeftWidth: 1, borderColor: color.border },
    detailPanelNarrow: { width: '100%', paddingLeft: 0, paddingTop: 16, marginTop: 16, borderLeftWidth: 0, borderTopWidth: 1 },
    detailSummary: { gap: 16 },
    detailTitleRow: { minHeight: 36, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    detailTaskTitle: { flex: 1, minWidth: 0, color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
    detailTitleActions: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 0 },
      tabs: { minHeight: 64, flexDirection: 'row', flexWrap: 'wrap', rowGap: 8, columnGap: 12, borderBottomWidth: 1, borderColor: color.border },
    tab: { minHeight: 28, justifyContent: 'flex-start', paddingHorizontal: 4, borderBottomWidth: 2, borderBottomColor: 'transparent' },
    tabSelected: { borderBottomColor: color.primary },
      tabText: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
    tabTextSelected: { color: color.primary, fontWeight: '700' },
    detailColumns: { flexDirection: 'column', gap: 14 },
    mainColumn: { width: '100%', gap: 14 },
    sideColumn: { width: '100%', gap: 14 },
    cell: { color: color.text, fontFamily: font.family, fontSize: 12, lineHeight: 18 },
    cellStrong: { color: color.text, fontFamily: font.family, fontSize: 12, lineHeight: 18, fontWeight: '600' },
    timelineItem: { gap: 4, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: color.border },
  card: { gap: 12, padding: 16, borderWidth: 1, borderColor: color.border, borderRadius: 8, backgroundColor: color.bg },
    summaryCard: { gap: 8, padding: 16, borderWidth: 1, borderColor: color.border, borderRadius: 8, backgroundColor: color.bg },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  summaryGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 20 },
  code: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 19, fontWeight: '600' },
  taskName: { color: color.text, fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '700' },
  sectionTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '700' },
  info: { gap: 3 },
  infoLabel: { color: color.textMuted, fontFamily: font.family, fontSize: 12, lineHeight: 17 },
  infoValue: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  meta: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 19 },
  listRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, paddingVertical: 10, borderTopWidth: 1, borderColor: color.border },
  rowCopy: { flex: 1, gap: 3 },
  itemTitle: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
      body: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  result: { fontFamily: font.family, fontSize: 12, lineHeight: 18, fontWeight: '700' },
  pass: { color: '#166534' },
  notPass: { color: '#991B1B' },
  waived: { color: '#9A3412' },
  pointCard: { gap: 8, paddingVertical: 10, borderTopWidth: 1, borderColor: color.border },
    issueSummary: { gap: 6, paddingVertical: 10, borderTopWidth: 1, borderColor: color.border },
    issueBlocking: { color: '#991B1B', fontFamily: font.family, fontSize: 12, lineHeight: 18, fontWeight: '700' },
    summaryInspectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
    summaryInspectionText: { flex: 1, gap: 2 },
    inspectionBlock: { gap: 6, paddingVertical: 12, borderTopWidth: 1, borderColor: color.border },
    inspectionHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
    criteriaTable: { gap: 4, paddingLeft: 8 },
    criteriaRow: { gap: 2 },
    criteriaContent: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
    defectText: { color: '#991B1B', fontFamily: font.family, fontSize: 13, lineHeight: 19 },
    inspectionFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
    photoCountLabel: { color: color.primary, fontFamily: font.family, fontSize: 13, lineHeight: 19, fontWeight: '600' },
    exportLabel: { color: color.primary, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
    summaryIssueRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
    summaryIssueCopy: { flex: 1, gap: 4 },
  tableTitle: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  table: { width: '100%', minWidth: 560 },
  tableHeader: { minHeight: 36, flexDirection: 'row', alignItems: 'center', backgroundColor: color.bgMuted },
  tableRow: { minHeight: 40, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderColor: color.border },
  tableHeading: { paddingHorizontal: 6, color: color.textMuted, fontFamily: font.family, fontSize: 12, lineHeight: 18, fontWeight: '700' },
  tableCellBlock: { justifyContent: 'center', gap: 1, paddingHorizontal: 6 },
  tableCell: { paddingHorizontal: 6, color: color.text, fontFamily: font.family, fontSize: 12, lineHeight: 18 },
  progressTime: { width: '28%' },
  progressStep: { width: '17%' },
  progressQuantity: { width: '30%' },
  progressRecorder: { width: '25%' },
  logDate: { width: '23%' },
  logContent: { width: '38%' },
  logWorkers: { width: '16%' },
  logRecorder: { width: '23%' },
    logCorrectionButton: { minHeight: 30, justifyContent: 'center', alignSelf: 'flex-start', marginLeft: 6 },
    logCorrectionText: { color: color.primary, fontFamily: font.family, fontSize: 11, lineHeight: 16, fontWeight: '600' },
  notApplied: { color: '#991B1B', fontFamily: font.family, fontSize: 9, lineHeight: 12, fontWeight: '600' },
  emptyTable: { paddingVertical: 10, color: color.textMuted, fontFamily: font.family, fontSize: 12, lineHeight: 18 },
    exceptionBlock: { gap: 10, paddingTop: 12, borderTopWidth: 1, borderColor: color.border },
    exceptionList: { gap: 6 },
    exceptionBlockers: { gap: 6, padding: 10, borderRadius: 8, backgroundColor: '#FFFBEB' },
  pendingPill: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12, color: '#92400E', backgroundColor: '#FEF3C7', fontFamily: font.family, fontSize: 12, lineHeight: 16 },
  fieldGroup: { gap: 6 },
  label: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
    input: { minHeight: 40, borderWidth: 1, borderColor: color.border, borderRadius: 6, paddingHorizontal: 10, color: color.text, fontFamily: font.family, fontSize: 14, outlineWidth: 0 },
  textArea: { minHeight: 92, borderWidth: 1, borderColor: color.border, borderRadius: 8, padding: 12, color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20, outlineWidth: 0 },
    revokeChoices: { gap: 8 },
    revokeChoice: { minHeight: 36, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, borderWidth: 1, borderColor: color.border, borderRadius: 6, backgroundColor: color.bg },
    revokeChoiceSelected: { borderWidth: 2, borderColor: color.primary, backgroundColor: color.primaryLight },
    revokeChoiceText: { color: color.text, fontFamily: font.family, fontSize: 13, lineHeight: 18, fontWeight: '600' },
    revokeChoiceTextSelected: { color: color.primary },
    crewSelect: { minHeight: 36 },
    dialogDescription: { color: color.textMuted, fontFamily: font.family, fontSize: 12, lineHeight: 17 },
    overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16, backgroundColor: color.overlay },
    dialog: { width: '100%', maxWidth: 440, gap: 12, padding: 16, borderRadius: 8, backgroundColor: color.bg },
    crewReportDialog: { maxWidth: 412, maxHeight: '90%', gap: 16, padding: 20, borderRadius: 12 },
    crewReportNotice: { padding: 12, borderRadius: 8, color: '#9A3412', backgroundColor: '#FFEDD5', fontFamily: font.family, fontSize: 13, lineHeight: 19 },
    crewReportDialogScroll: { flexShrink: 1 },
    crewReportDialogContent: { gap: 12, paddingBottom: 4 },
    crewReportSummaryInput: { minHeight: 72, borderRadius: 8, padding: 10 },
    crewReportChoiceRow: { flexDirection: 'row', gap: 8 },
    crewReportChoice: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8, borderWidth: 1, borderColor: color.border, borderRadius: 8, backgroundColor: color.bg },
    crewReportChoiceSelected: { borderWidth: 2, borderColor: color.primary, backgroundColor: color.primaryLight },
    crewReportChoiceText: { color: color.text, fontFamily: font.family, fontSize: 12, lineHeight: 18, fontWeight: '600', textAlign: 'center' },
    crewReportChoiceTextSelected: { color: color.primary },
    crewReportReasonInput: { minHeight: 40, borderRadius: 8 },
    crewReportEntry: { gap: 6, paddingTop: 10, borderTopWidth: 1, borderColor: color.border },
    crewReportProxyPill: { overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, color: '#9A3412', backgroundColor: '#FFEDD5', fontFamily: font.family, fontSize: 11, lineHeight: 16, fontWeight: '600' },
    crewReportRevision: { color: '#9A3412', fontFamily: font.family, fontSize: 12, lineHeight: 18 },
          changePlanDialog: { maxWidth: 560, maxHeight: '90%', borderRadius: 12 },
      changePlanScroll: { flexShrink: 1 },
      changePlanFields: { gap: 12, paddingBottom: 4 },
        changePlanDateRow: { flexDirection: 'row', gap: 12 },
        changePlanDateRowNarrow: { flexDirection: 'column' },
        planDateField: { flex: 1, minWidth: 0 },
        planDescription: { minHeight: 72 },
        planMoreToggle: { minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 1, borderColor: color.border },
        planMoreText: { color: color.primary, fontFamily: font.family, fontSize: 13, lineHeight: 18, fontWeight: '600' },
        planMoreGlyph: { color: color.primary, fontFamily: font.family, fontSize: 18, lineHeight: 24 },
      readOnlyPlanField: { gap: 6, padding: 10, borderWidth: 1, borderColor: color.border, borderRadius: 6, backgroundColor: color.bgMuted },
    dailyLogDialog: { maxWidth: 400 },
    readOnlyLogDate: { minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10, borderWidth: 1, borderColor: color.border, borderRadius: 6, backgroundColor: '#E5E7EB' },
    sourceLog: { gap: 5, padding: 10, borderRadius: 6, backgroundColor: '#EFF6FF' },
    sourceLogText: { color: color.text, fontFamily: font.family, fontSize: 13, lineHeight: 19 },
    dailyLogTextArea: { minHeight: 96 },
    dailyLogWorkers: { minHeight: 38, borderWidth: 1, borderColor: color.border, borderRadius: 6, paddingHorizontal: 10, color: color.text, fontFamily: font.family, fontSize: 14, outlineWidth: 0 },
      dialogTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
    suspendDialog: { maxWidth: 480 },
    suspendReasonArea: { minHeight: 72 },
      cancelledNotice: { padding: 10, borderRadius: 8, color: '#991B1B', backgroundColor: '#FEF2F2', fontFamily: font.family, fontSize: 13, lineHeight: 19 },
      dependentError: { gap: 8 },
      cancelDependentRow: { paddingVertical: 8, borderTopWidth: 1, borderColor: color.border },
      cancelDependentInfo: { flex: 1, gap: 6 },
      cancelDialog: { maxWidth: 480, gap: 16, padding: 20, borderRadius: 12 },
      cancelDescription: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
      cancelReasonArea: { minHeight: 72, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
      cancelDependentList: { gap: 6, padding: 12, borderRadius: 8, backgroundColor: color.bgMuted },
      cancelDialogActions: { justifyContent: 'flex-start', gap: 12 },
      cancelActionButton: { flex: 1, alignSelf: 'stretch', minHeight: 36, minWidth: 0, borderRadius: 8 },
        reopenActionGroup: { alignItems: 'flex-start', gap: 4 },
        reopenWarning: { color: '#5C5C5C', fontFamily: font.family, fontSize: 12, lineHeight: 18 },
        reopenDialog: { width: '100%', maxWidth: 420, gap: 12, padding: 16, borderRadius: 8 },
        reopenDescription: { color: '#1A1A1A', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
        reopenDescriptionInput: { minHeight: 52, paddingHorizontal: 12, paddingVertical: 8 },
        reopenDialogActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  dialogActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
    completeActionGroup: { alignItems: 'flex-start', gap: 4 },
    completeWarning: { color: '#991B1B', fontFamily: font.family, fontSize: 12, lineHeight: 18 },
    completionDialog: { maxWidth: 480, gap: 16, padding: 20, borderRadius: 12 },
    completionDialogActions: { justifyContent: 'flex-start', gap: 12 },
    completionButton: { flex: 1, minWidth: 0, minHeight: 36, borderRadius: 8 },
    completeBlockerDialog: { maxWidth: 480, gap: 14, padding: 20, borderRadius: 12 },
    completeBlockerTitle: { color: '#B91C1C', fontFamily: font.family, fontSize: 18, lineHeight: 26, fontWeight: '700' },
    completeBlockerRow: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 8, backgroundColor: '#FEF2F2' },
    completeBlockerText: { flex: 1, color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
    completeBlockerLink: { color: color.primary, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
    revisionInput: { minHeight: 104 },
    supplementaryDialog: { maxWidth: 520, gap: 16, padding: 20, borderRadius: 12 },
    supplementaryNote: { minHeight: 80 },
  notice: { padding: 12, color: '#92400E', backgroundColor: '#FEF3C7', borderRadius: 8, fontFamily: font.family, fontSize: 13, lineHeight: 19 },
  message: { color: '#166534', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  error: { padding: 12, color: '#991B1B', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  loading: { flex: 1 },
  state: { padding: 16, color: color.text },
});
