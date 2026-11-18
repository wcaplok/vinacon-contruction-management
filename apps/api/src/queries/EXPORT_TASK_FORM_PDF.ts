import {
  CHECKLIST_RESULT_LABEL,
  CONCLUSION_LABEL,
  EXCEPTION_STATUS_LABEL,
  ISSUE_CATEGORY_LABEL,
  ISSUE_LEVEL_LABEL,
  ISSUE_STATUS_LABEL,
  POINT_TIMING_LABEL,
  PROGRESS_STEP_LABEL,
  REVIEW_DECISION_LABEL,
  REVIEW_PROPOSAL_LABEL,
  REVIEW_REASON_LABEL,
  ROLE_LABEL,
  TASK_FORM_PDF_LABEL,
  TASK_STATUS_LABEL,
  blockerSchema,
  issueSchema,
  taskDetailSchema,
  timelineItemSchema,
  type TaskDetailDto,
  type TimelineItem,
} from '@vinacon/shared';
import { db } from '../db/kysely';
import { createFormPdf, type FormPdfField, type FormPdfInput, type FormPdfSection, type FormPdfSignature, type FormPdfTable } from '../services/form-pdf';
import type { QueryHandler } from './types';
import { ISSUE } from './ISSUE';
import { TASK } from './TASK';
import { TASK_START_BLOCKERS } from './TASK_START_BLOCKERS';
import { TASK_TIMELINE } from './TASK_TIMELINE';

export const EXPORT_TASK_FORM_PDF: QueryHandler<'EXPORT_TASK_FORM_PDF'> = async (ctx, params) => {
  const [taskData, timelineData] = await Promise.all([
    TASK(ctx, { taskId: params.taskId }),
    TASK_TIMELINE(ctx, { taskId: params.taskId }),
  ]);
  const task = taskDetailSchema.parse(taskData);
  const timeline = timelineItemSchema.array().parse(timelineData);
  const [project, projectSection] = await Promise.all([
    db.selectFrom('project').select(['code', 'name']).where('id', '=', String(task.projectId)).executeTakeFirstOrThrow(),
    db.selectFrom('project_section').select(['code', 'name']).where('id', '=', String(task.sectionId)).executeTakeFirstOrThrow(),
  ]);

  const fields = commonFields(task, projectSection.code, projectSection.name);
  // Cần xác thực khi khảo sát thực tế: nhãn cột nhỏ/mờ trong ảnh mẫu chưa đủ nét để đối chiếu từng trường.
  const sections: FormPdfSection[] = [];
  const signatures: FormPdfSignature[] = [];

  switch (params.form) {
    case 'TASK_ASSIGNMENT': {
      const assignmentEvent = latestTimeline(timeline, (item) => item.kind === 'ASSIGNMENT' && item.title.startsWith('Giao '));
      sections.push(section('Nội dung và phạm vi thực hiện', {
        paragraphs: [task.description ?? '', task.technicalRequirements ?? '', task.referenceDocuments ?? ''],
      }));
      sections.push(section('Lịch và khối lượng', {
        fields: [
          field('Bắt đầu theo kế hoạch', task.plannedStartDate),
          field('Hạn hoàn thành', task.dueDate),
          field('Khối lượng dự kiến', quantity(task.plannedQuantity, task.unit)),
          field('Thời điểm giao', dateTime(assignmentEvent?.at)),
          field('Người giao việc', assignmentEvent?.actorName ?? task.assignment?.assignedByName),
          field('Thời điểm tiếp nhận', dateTime(task.assignment?.acceptedAt)),
        ],
      }));
      sections.push(section('Mốc kiểm sau thi công', {
        table: table(['Mốc kiểm', 'Thời điểm', 'Kết quả gần nhất'], task.points
          .filter((point) => point.timing === 'AFTER')
          .map((point) => [
            point.name,
            POINT_TIMING_LABEL[point.timing],
            point.latestConclusion === null ? '' : CONCLUSION_LABEL[point.latestConclusion],
          ])),
      }));
      signatures.push(signature('Điều phối viên', 'Người giao việc - ký, ghi rõ họ tên'));
      signatures.push(signature('Tổ trưởng', 'Người nhận việc - ký, ghi rõ họ tên', task.assignment?.leaderName));
      break;
    }
    case 'PRESTART_CHECKLIST': {
      const blockers = blockerSchema.array().parse(await TASK_START_BLOCKERS(ctx, { taskId: task.id }));
      sections.push(section('A. Checklist điều kiện bắt đầu (Tổ trưởng kiểm)', {
        table: table(['STT', 'Nội dung kiểm tra', 'Căn cứ / Yêu cầu', 'Bắt buộc', 'Kết quả', 'Ghi chú'], task.checklist.map((item, index) => [
          String(index + 1),
          item.content,
          '',
          item.isMandatory ? 'Có' : 'Không',
          item.waived ? CHECKLIST_RESULT_LABEL.WAIVED : item.result === null ? '' : CHECKLIST_RESULT_LABEL[item.result],
          item.note ?? '',
        ])),
      }));
      sections.push(section('B. Mốc kiểm trước thi công (QC kiểm)', {
        table: table(['Mốc kiểm', 'Kết quả gần nhất', 'Thời điểm kiểm', 'Mã lần kiểm'], task.points
          .filter((point) => point.timing === 'BEFORE')
          .map((point) => {
            const inspection = latestPointInspection(point);
            return [
              point.name,
              point.latestConclusion === null ? 'Chưa kiểm' : CONCLUSION_LABEL[point.latestConclusion],
              dateTime(inspection?.recordedAt),
              inspection ? String(inspection.id) : '',
            ];
          })),
      }));
      sections.push(section('C. Tổng hợp và kết luận', {
        checks: [
          { label: 'Đủ điều kiện bắt đầu', checked: blockers.length === 0 },
          { label: 'Chưa đủ điều kiện bắt đầu', checked: blockers.length > 0 },
        ],
        paragraphs: blockers.map((blocker) => `${blocker.description}${blocker.todo ? ` — ${blocker.todo}` : ''}`),
      }));
      signatures.push(signature('Tổ trưởng', 'Người kiểm tra - ký, ghi rõ họ tên', task.assignment?.leaderName));
      signatures.push(signature('QC', 'Kiểm mốc trước thi công, nếu có - ký, ghi rõ họ tên'));
      break;
    }
    case 'TASK_REOPEN': {
      const reopenEvent = latestTimeline(timeline, (item) => item.kind === 'STATUS' && item.title.toLowerCase().includes('mở lại'));
      const completedEvent = latestTimeline(timeline, (item) => item.kind === 'STATUS'
        && item.title.includes(TASK_STATUS_LABEL.COMPLETED)
        && (!reopenEvent || Date.parse(item.at) <= Date.parse(reopenEvent.at)));
      sections.push(section('A. Lý do mở lại', {
        fields: [
          field('Ngày Hoàn tất trước đó', dateTime(completedEvent?.at)),
          field('Người quyết định', reopenEvent?.actorName),
          field('Quyết định lúc', dateTime(reopenEvent?.at)),
        ],
        paragraphs: [reopenEvent?.reason ?? ''],
      }));
      sections.push(section('B. Ảnh hưởng', {
        fields: [
          field('Tổ thực hiện hiện nay', task.assignment?.crewName),
          field('Trạng thái Công việc hiện tại', TASK_STATUS_LABEL[task.status]),
        ],
      }));
      sections.push(section('C. Quyết định của Quản lý dự án', {
        fields: [field('Quyết định', reopenEvent?.title), field('Thời điểm', dateTime(reopenEvent?.at))],
      }));
      signatures.push(signature('Quản lý dự án', 'Người quyết định - ký, ghi rõ họ tên', reopenEvent?.actorName));
      signatures.push(signature('Điều phối viên phụ trách', 'Đã nhận thông báo - ký, ghi rõ họ tên'));
      break;
    }
    case 'CREW_REPORT': {
      const reportEvent = latestTimeline(timeline, (item) => item.kind === 'CREW_REPORT' && item.title.startsWith('Gửi báo cáo cấp tổ'));
      const completionEvent = latestTimeline(timeline, (item) => item.kind === 'STATUS'
        && (item.title.includes('Xác nhận Hoàn tất')
          || item.title.includes('Yêu cầu xem lại')
          || item.title.includes('Yêu cầu kiểm bổ sung')
          || item.title.includes(TASK_STATUS_LABEL.COMPLETED)));
      const startedEvent = latestTimeline(timeline, (item) => item.kind === 'STATUS' && item.title.includes('Bắt đầu'));
      const constructionDoneEvent = latestTimeline(timeline, (item) => item.kind === 'STATUS'
        && item.title.includes(TASK_STATUS_LABEL.CONSTRUCTION_DONE));
      const latestPassedInspection = task.points.flatMap((point) => point.inspections)
        .filter((inspection) => inspection.conclusion === 'PASS')
        .sort((left, right) => Date.parse(right.recordedAt) - Date.parse(left.recordedAt))[0];
      const report = task.latestCrewReport;
      sections.push(section('A. Kết quả thực hiện (Tổ trưởng báo cáo)', {
        fields: [
          field('Số lần báo cáo', report?.submissionNo === undefined ? '' : String(report.submissionNo)),
          field('Thời điểm gửi', dateTime(reportEvent?.at)),
          field('Bắt đầu theo kế hoạch', task.plannedStartDate),
          field('Hạn hoàn thành', task.dueDate),
          field('Bắt đầu thực tế', dateTime(startedEvent?.at)),
          field('Thi công xong thực tế', dateTime(constructionDoneEvent?.at)),
          field('Ngày Đạt (QC)', latestPassedInspection?.recordedAt ?? ''),
          field('Khối lượng cộng dồn / dự kiến', `${quantity(task.cumulativeQuantity, task.unit)} / ${quantity(task.plannedQuantity, task.unit)}`),
          field('Phần tồn đọng', report?.hasBacklog ? 'Có' : report ? 'Không' : ''),
          field('Gửi thay', report?.isProxy ? 'Có' : 'Không'),
        ],
        paragraphs: [report?.summary ?? '', report?.backlogNote ?? ''],
      }));
      sections.push(section('B. Các lần kiểm chất lượng', {
        table: table(['STT', 'Mã lần kiểm', 'Mốc kiểm', 'Kết quả', 'Ngày kiểm'], inspectionRows(task)),
      }));
      sections.push(section('C. Xác nhận của Điều phối viên', {
        checks: [
          { label: 'Xác nhận Hoàn tất', checked: completionEvent?.title.includes('Xác nhận Hoàn tất') === true
            || completionEvent?.title.includes(TASK_STATUS_LABEL.COMPLETED) === true },
          { label: 'Yêu cầu xem lại', checked: completionEvent?.title.includes('Yêu cầu xem lại') === true },
          { label: 'Yêu cầu kiểm bổ sung', checked: completionEvent?.title.includes('Yêu cầu kiểm bổ sung') === true },
        ],
        fields: [
          field('Thời điểm xác nhận', dateTime(completionEvent?.at)),
          field('Ghi chú', completionEvent?.reason),
        ],
      }));
      signatures.push(signature('Tổ trưởng', 'Người báo cáo - ký, ghi rõ họ tên', reportEvent?.actorName));
      signatures.push(signature('Điều phối viên', 'Người xác nhận - ký, ghi rõ họ tên', completionEvent?.actorName));
      break;
    }
    case 'CORRECTION_REQUEST': {
      const revisionEvent = latestTimeline(timeline, (item) => item.kind === 'STATUS'
        && (item.title.includes('Yêu cầu làm lại') || item.title.includes('Yêu cầu xem lại')));
      const failures = await loadFailedCriteria(task.id);
      const fixedEvent = latestTimeline(timeline, (item) => item.kind === 'STATUS' && item.title.toLowerCase().includes('khắc phục'));
      const reinspect = latestTimeline(timeline, (item) => item.kind === 'INSPECTION' && item.title.includes('Kiểm lại'));
      const reinspectConclusion = reinspect?.title.includes(CONCLUSION_LABEL.PASS)
        ? CONCLUSION_LABEL.PASS
        : reinspect?.title.includes(CONCLUSION_LABEL.FAIL) ? CONCLUSION_LABEL.FAIL : '';
      sections.push(section('A. Nội dung cần khắc phục (QC lập)', {
        fields: [
          field('Số phiếu khắc phục', revisionEvent?.refId === null || revisionEvent?.refId === undefined ? '' : String(revisionEvent.refId)),
          field('Ngày lập', dateTime(revisionEvent?.at)),
          field('Người lập (QC)', revisionEvent?.actorName),
          field('Mã lần kiểm', failures[0]?.inspectionId),
        ],
        table: table(['STT', 'Nội dung không đạt', 'Vị trí', 'Yêu cầu khắc phục', 'Ảnh của QC'], failures.map((row, index) => [
          String(index + 1),
          row.criterion,
          row.pointName,
          '',
          '',
        ])),
      }));
      sections.push(section('B. Kết quả khắc phục (Tổ trưởng ghi)', {
        table: table(['STT', 'Nội dung đã xử lý', 'Thời điểm hoàn thành', 'Ghi chú'], fixedEvent ? [[
          '1', fixedEvent.reason ?? '', dateTime(fixedEvent.at), '',
        ]] : []),
        fields: [field('Thời điểm báo đã khắc phục', dateTime(fixedEvent?.at))],
      }));
      sections.push(section('C. Kết quả kiểm lại (QC ghi)', {
        fields: [field('Kết quả', reinspectConclusion), field('Mã lần kiểm lại', String(reinspect?.refId ?? ''))],
      }));
      signatures.push(signature('QC', 'Người lập yêu cầu - ký, ghi rõ họ tên', revisionEvent?.actorName));
      signatures.push(signature('Tổ trưởng', 'Người ghi kết quả khắc phục - ký, ghi rõ họ tên', fixedEvent?.actorName));
      signatures.push(signature('QC', 'Người kiểm lại - ký, ghi rõ họ tên', reinspect?.actorName));
      break;
    }
    case 'QUALITY_INSPECTION': {
      const inspection = latestInspection(task);
      const inspectionPoint = inspection === null ? null : task.points.find((point) => point.id === inspection.pointId) ?? null;
      const criterionResults = inspection === null
        ? new Map<number, { result: 'PASS' | 'FAIL'; defectDescription: string | null }>()
        : await loadInspectionCriterionResults(inspection.id);
      sections.push(section('A. Thông tin kiểm tra', {
        fields: [
          field('Mã lần kiểm', inspection?.id),
          field('Vị trí kiểm', task.areaName),
          field('Ngày giờ kiểm', inspection?.recordedAt),
          field('Tên mốc kiểm', inspectionPoint?.name),
          field('Lần kiểm trước', inspection?.previousInspectionId),
        ],
        checks: [
          { label: 'Trước thi công', checked: inspectionPoint?.timing === 'BEFORE' },
          { label: 'Sau Thi công xong', checked: inspectionPoint?.timing === 'AFTER' },
          { label: 'Kiểm lần đầu', checked: Boolean(inspection && inspection.previousInspectionId === null) },
          { label: 'Kiểm lại', checked: Boolean(inspection?.previousInspectionId) },
          { label: 'Kiểm bổ sung', checked: false },
        ],
      }));
      let criterionIndex = 0;
      sections.push(section('B. Tiêu chí kiểm tra', {
        table: table(['STT', 'Tiêu chí kiểm tra', 'Căn cứ / yêu cầu', 'Kết quả', 'Giá trị / thông tin kiểm tra', 'Mô tả lỗi, ghi chú'], task.points.flatMap((point) => point.criteria.map((criterion) => {
          criterionIndex += 1;
          const result = criterionResults.get(criterion.id);
          return [
            String(criterionIndex),
            criterion.content,
            criterion.methodTolerance ?? '',
            result ? CONCLUSION_LABEL[result.result] : '',
            '',
            result?.defectDescription ?? '',
          ];
        }))),
      }));
      sections.push(section('C. Kết luận', {
        checks: [
          { label: 'Đạt', checked: inspection?.conclusion === 'PASS' },
          { label: 'Không đạt', checked: inspection?.conclusion === 'FAIL' },
        ],
      }));
      signatures.push(signature('QC', 'Người kiểm tra - ký, ghi rõ họ tên'));
      break;
    }
    case 'TASK_ADJUSTMENT': {
      const changeEvent = latestTimeline(timeline, (item) => item.kind === 'CHANGE'
        || (item.kind === 'STATUS' && /Điều chỉnh|Tạm dừng|Tiếp tục|Hủy Công việc/.test(item.title)));
      const adjustmentEvents = timeline.filter((item) => item.kind === 'CHANGE'
        || (item.kind === 'STATUS' && /Điều chỉnh|Tạm dừng|Tiếp tục|Hủy Công việc/.test(item.title)));
      sections.push(section('A. Điều chỉnh lịch, hạn, nội dung', {
        fields: [
          field('Loại điều chỉnh', changeEvent?.title),
          field('Trạng thái hiện tại', TASK_STATUS_LABEL[task.status]),
          field('Người lập', changeEvent?.actorName),
          field('Thời điểm', dateTime(changeEvent?.at)),
        ],
        table: table(['Thời điểm', 'Nội dung điều chỉnh', 'Lý do'], adjustmentEvents.map((item) => [dateTime(item.at), item.title, item.reason ?? ''])),
      }));
      sections.push(section('B. Tạm dừng, tiếp tục', {
        paragraphs: adjustmentEvents.filter((item) => /Tạm dừng|Tiếp tục/.test(item.title)).map((item) => `${dateTime(item.at)} · ${item.title}${item.reason ? ` · ${item.reason}` : ''}`),
      }));
      sections.push(section('C. Hủy Công việc', {
        paragraphs: adjustmentEvents.filter((item) => item.title.includes('Hủy Công việc')).map((item) => `${dateTime(item.at)} · ${item.title}${item.reason ? ` · ${item.reason}` : ''}`),
      }));
      sections.push(section('D. Lý do và quyết định', { paragraphs: [changeEvent?.reason ?? ''] }));
      signatures.push(signature('Điều phối viên', 'Người đề nghị - ký, ghi rõ họ tên', changeEvent?.actorName));
      signatures.push(signature('Quản lý dự án', 'Khi hủy - ký, ghi rõ họ tên'));
      break;
    }
    case 'ISSUE_REPORT': {
      const issueEvent = latestTimeline(timeline, (item) => item.kind === 'ISSUE');
      const issue = issueEvent?.refId === null || issueEvent?.refId === undefined
        ? null
        : issueSchema.safeParse(await ISSUE(ctx, { issueId: issueEvent.refId }));
      const details = issue?.success ? issue.data : null;
      const issueHistory = issueEvent
        ? timeline.filter((item) => item.kind === 'ISSUE' && item.refId === issueEvent.refId)
        : [];
      sections.push(section('A. Nội dung vướng mắc', {
        checks: [
          { label: ROLE_LABEL.CREW_LEADER, checked: issueEvent?.actorRole === 'CREW_LEADER' },
          { label: ROLE_LABEL.QC, checked: issueEvent?.actorRole === 'QC' },
          { label: ROLE_LABEL.COORDINATOR, checked: issueEvent?.actorRole === 'COORDINATOR' },
          ...Object.entries(ISSUE_CATEGORY_LABEL).map(([category, label]) => ({ label, checked: details?.category === category })),
          ...Object.entries(ISSUE_LEVEL_LABEL).map(([level, label]) => ({ label, checked: details?.level === level })),
          { label: 'Có', checked: details?.isBlocking === true },
          { label: 'Không', checked: details?.isBlocking === false },
        ],
        fields: [
          field('Người ghi nhận', details?.reporterName ?? issueEvent?.actorName),
          field('Thời điểm ghi nhận', dateTime(details?.recordedAt ?? issueEvent?.at)),
        ],
        paragraphs: [details?.content ?? issueEvent?.title ?? ''],
      }));
      sections.push(section('B. Nhận xử lý, chuyển cấp và cách giải quyết', {
        fields: [field('Nguyên nhân nằm ngoài Tổ', details?.externalCause === null || details === null ? '' : details.externalCause ? 'Có' : 'Không')],
        table: table(['STT', 'Thời điểm', 'Người xử lý', 'Nhận xử lý / Chuyển cấp (kèm lý do)', 'Cấp', 'Trạng thái'], issueHistory.map((item, index) => [
          String(index + 1),
          dateTime(item.at),
          item.actorName,
          item.title,
          '',
          '',
        ])),
        paragraphs: [details?.resolution ?? ''],
      }));
      sections.push(section('C. Xác nhận đóng', {
        checks: Object.entries(ISSUE_STATUS_LABEL).map(([status, label]) => ({ label, checked: details?.status === status })),
      }));
      signatures.push(signature('Người ghi nhận', 'Ký, ghi rõ họ tên', details?.reporterName));
      signatures.push(signature('Người xử lý', 'Ký, ghi rõ họ tên', details?.handlerName));
      break;
    }
    case 'PROGRESS_LOG': {
      const progressEvent = latestTimeline(timeline, (item) => item.kind === 'PROGRESS' || item.kind === 'LOG');
      const logDate = task.dailyLogs[0]?.logDate;
      const logsForDate = logDate ? task.dailyLogs.filter((log) => log.logDate === logDate) : task.dailyLogs.slice(0, 1);
      const progress = task.progressUpdates.find((item) => item.id === progressEvent?.refId) ?? task.progressUpdates[0];
      sections.push(section('A. Nhật ký thực hiện', {
        table: table(['STT', 'Thời điểm', 'Nội dung thực hiện', 'Số người', 'Người ghi'], logsForDate.map((log, index) => [
          String(index + 1),
          dateTime(log.recordedAt),
          log.content,
          log.workerCount === null ? '' : String(log.workerCount),
          log.recordedByName,
        ])),
      }));
      sections.push(section('B. Tiến độ', {
        checks: Object.entries(PROGRESS_STEP_LABEL).map(([step, label]) => ({
          label,
          checked: progress?.step === step,
        })),
        fields: [
          field('Ngày ghi', dateTime(progress?.recordedAt ?? progressEvent?.at)),
          field('Mức hoàn thành', progress ? PROGRESS_STEP_LABEL[progress.step] : ''),
          field('Khối lượng hôm nay', quantity(progress?.quantityToday ?? null, task.unit)),
          field('Khối lượng cộng dồn / dự kiến', `${quantity(progress?.cumulativeQuantity ?? task.cumulativeQuantity, task.unit)} / ${quantity(task.plannedQuantity, task.unit)}`),
          field('Số người thực hiện', logsForDate.find((log) => log.workerCount !== null)?.workerCount?.toString() ?? ''),
          field('Người ghi', progressEvent?.actorName),
        ],
        paragraphs: [progressEvent?.title ?? ''],
      }));
      sections.push(section('C. Báo Thi công xong', {
        checks: [{ label: 'Tổ đã làm xong phạm vi được giao - báo Thi công xong', checked: task.status === 'CONSTRUCTION_DONE' || task.status === 'CREW_REPORTED' || task.status === 'PASSED' || task.status === 'COMPLETED' }],
        fields: [field('Thời điểm báo', dateTime(latestTimeline(timeline, (item) => item.kind === 'STATUS' && item.title.includes(TASK_STATUS_LABEL.CONSTRUCTION_DONE))?.at))],
      }));
      signatures.push(signature('Người ghi nhật ký', 'Tổ trưởng hoặc Điều phối viên - ký, ghi rõ họ tên', progressEvent?.actorName));
      signatures.push(signature('Điều phối viên phụ trách', 'Đã xem - ký, ghi rõ họ tên'));
      break;
    }
    case 'START_EXCEPTION': {
      const exception = task.exceptions[0] ?? null;
      const exceptionEvent = latestTimeline(timeline, (item) => item.kind === 'EXCEPTION');
      sections.push(section('A. Điều kiện đề nghị miễn', {
        checks: [
          { label: TASK_STATUS_LABEL.AWAITING_ACCEPTANCE, checked: task.status === 'AWAITING_ACCEPTANCE' },
          { label: TASK_STATUS_LABEL.ACCEPTED, checked: task.status === 'ACCEPTED' },
        ],
        fields: [
          field('Người đề nghị', exception?.requestedByName ?? exceptionEvent?.actorName),
          field('Ngày đề nghị', dateTime(exception?.requestedAt ?? exceptionEvent?.at)),
          field('Trạng thái Công việc', TASK_STATUS_LABEL[task.status]),
          field('Trạng thái đề nghị', exception ? EXCEPTION_STATUS_LABEL[exception.status] : ''),
        ],
        table: table(['Loại điều kiện', 'Điều kiện đề nghị miễn'], exception?.items.map((item) => [item.kind, item.description]) ?? []),
        paragraphs: [exception?.reason ?? exceptionEvent?.reason ?? '', exception?.risk ?? '', exception?.mitigation ?? ''],
      }));
      sections.push(section('B. Quyết định của Quản lý dự án', {
        checks: [
          { label: 'Duyệt', checked: exception?.status === 'APPROVED' },
          { label: 'Không duyệt', checked: exception?.status === 'REJECTED' },
        ],
        fields: [
          field('Người quyết định', exception?.decidedByName),
          field('Quyết định lúc', dateTime(exception?.decidedAt)),
        ],
        paragraphs: [exception?.decisionNote ?? ''],
      }));
      signatures.push(signature('Người đề nghị', 'Tổ trưởng hoặc Điều phối viên - ký, ghi rõ họ tên', exception?.requestedByName));
      signatures.push(signature('Quản lý dự án', 'Ký, ghi rõ họ tên', exception?.decidedByName));
      break;
    }
    case 'REVIEW_REQUEST': {
      const review = await loadLatestReviewRequest(task.id);
      const reviewEvents = review === null ? [] : timeline.filter((item) => item.kind === 'REVIEW' && item.refId === review.id);
      const requestEvent = reviewEvents.find((item) => item.title.startsWith('Yêu cầu xem xét:'))
        ?? latestTimeline(timeline, (item) => item.kind === 'REVIEW' && item.title.startsWith('Yêu cầu xem xét:'));
      const decisionEvent = reviewEvents.find((item) => item.title.startsWith('Xét:'));
      sections.push(section('A. Nội dung yêu cầu (Tổ trưởng lập)', {
        checks: [
          ...Object.entries(REVIEW_REASON_LABEL).map(([reason, label]) => ({ label, checked: review?.reasonCode === reason })),
          ...Object.entries(REVIEW_PROPOSAL_LABEL).map(([proposal, label]) => ({ label, checked: review?.proposal === proposal })),
        ],
        fields: [
          field('Thời điểm gửi', dateTime(review?.requestedAt ?? requestEvent?.at)),
          field('Tổ tại thời điểm yêu cầu', review?.crewName),
        ],
        paragraphs: [review?.note ?? requestEvent?.reason ?? ''],
      }));
      sections.push(section('B. Quyết định xét yêu cầu (Điều phối viên lập)', {
        checks: Object.entries(REVIEW_DECISION_LABEL).map(([decision, label]) => ({
          label,
          checked: review?.decision === decision,
        })),
        fields: [field('Thời điểm xét', dateTime(review?.decidedAt ?? decisionEvent?.at))],
        paragraphs: [review?.response ?? decisionEvent?.reason ?? ''],
      }));
      signatures.push(signature('Tổ trưởng', 'Người yêu cầu - ký, ghi rõ họ tên', review?.requesterName ?? requestEvent?.actorName));
      signatures.push(signature('Điều phối viên', 'Người xét - ký, ghi rõ họ tên', review?.deciderName ?? decisionEvent?.actorName));
      break;
    }
  }

  const input: FormPdfInput = {
    formCode: params.form,
    title: TASK_FORM_PDF_LABEL[params.form],
    projectCode: project.code,
    projectName: project.name,
    taskCode: task.code,
    taskName: task.name,
    exportedBy: ctx.fullName,
    exportedAt: new Date(),
    fields,
    sections,
    signatures,
  };
  return createFormPdf(input);
};

function commonFields(task: TaskDetailDto, sectionCode: string, sectionName: string): FormPdfField[] {
  return [
    field('Hạng mục', `${sectionCode} · ${sectionName}`),
    field('Khu vực', `${task.areaCode} · ${task.areaName}`),
    field('Loại công việc', `${task.workTypeCode} · ${task.workTypeName}`),
    field('Tổ thực hiện', task.assignment?.crewName),
    field('Tổ trưởng', task.assignment?.leaderName),
    field('Trạng thái Công việc', TASK_STATUS_LABEL[task.status]),
  ];
}

function section(title: string, content: Omit<FormPdfSection, 'title'> = {}): FormPdfSection {
  return { title, ...content };
}

function field(label: string, value: string | number | null | undefined): FormPdfField {
  return { label, value: value === null || value === undefined ? '' : String(value) };
}

function table(headers: string[], rows: string[][]): FormPdfTable {
  return { headers, rows };
}

function signature(role: string, note: string, name?: string | null): FormPdfSignature {
  return { role, note, ...(name === undefined ? {} : { name }) };
}

function latestTimeline(items: TimelineItem[], predicate: (item: TimelineItem) => boolean): TimelineItem | null {
  return items.filter(predicate).sort((left, right) => Date.parse(right.at) - Date.parse(left.at))[0] ?? null;
}

function latestInspection(task: TaskDetailDto): TaskDetailDto['points'][number]['inspections'][number] | null {
  return task.points.flatMap((point) => point.inspections)
    .sort((left, right) => Date.parse(right.recordedAt) - Date.parse(left.recordedAt))[0] ?? null;
}

function latestPointInspection(point: TaskDetailDto['points'][number]): TaskDetailDto['points'][number]['inspections'][number] | null {
  return [...point.inspections].sort((left, right) => Date.parse(right.recordedAt) - Date.parse(left.recordedAt))[0] ?? null;
}

function inspectionRows(task: TaskDetailDto): string[][] {
  let rowNumber = 0;
  return task.points.flatMap((point) => point.inspections.map((inspection) => {
    rowNumber += 1;
    return [
      String(rowNumber),
      String(inspection.id),
      point.name,
      CONCLUSION_LABEL[inspection.conclusion],
      dateTime(inspection.recordedAt),
    ];
  })).slice(0, 3);
}

async function loadInspectionCriterionResults(inspectionId: number): Promise<Map<number, {
  result: 'PASS' | 'FAIL';
  defectDescription: string | null;
}>> {
  const rows = await db.selectFrom('criterion_result as result')
    .innerJoin('inspection_criterion as criterion', 'criterion.id', 'result.criterion_id')
    .select([
      'criterion.id as criterionId',
      'result.result as result',
      'result.defect_description as defectDescription',
    ])
    .where('result.inspection_id', '=', String(inspectionId))
    .orderBy('criterion.sort_order', 'asc')
    .execute();
  return new Map(rows.map((row) => [Number(row.criterionId), {
    result: row.result as 'PASS' | 'FAIL',
    defectDescription: row.defectDescription,
  }]));
}

async function loadFailedCriteria(taskId: number): Promise<Array<{
  inspectionId: number;
  pointName: string;
  criterion: string;
  description: string | null;
}>> {
  const rows = await db.selectFrom('inspection as inspection')
    .innerJoin('inspection_point as point', 'point.id', 'inspection.inspection_point_id')
    .innerJoin('criterion_result as result', 'result.inspection_id', 'inspection.id')
    .innerJoin('inspection_criterion as criterion', 'criterion.id', 'result.criterion_id')
    .select([
      'inspection.id as inspectionId',
      'point.name as pointName',
      'criterion.content as criterion',
      'result.defect_description as description',
    ])
    .where('inspection.task_id', '=', String(taskId))
    .where('inspection.conclusion', '=', 'FAIL')
    .where('inspection.apply_status', '!=', 'NOT_APPLIED')
    .where('result.result', '=', 'FAIL')
    .orderBy('inspection.recorded_at', 'desc')
    .orderBy('inspection.id', 'desc')
    .orderBy('criterion.sort_order', 'asc')
    .execute();
  return rows.map((row) => ({ ...row, inspectionId: Number(row.inspectionId) }));
}

async function loadLatestReviewRequest(taskId: number): Promise<{
  id: number;
  reasonCode: string;
  proposal: string | null;
  status: string;
  note: string | null;
  decision: string | null;
  decidedAt: Date | string | null;
  response: string | null;
  requestedAt: Date | string;
  requesterName: string | null;
  deciderName: string | null;
  crewName: string | null;
} | null> {
  const row = await db.selectFrom('review_request as request')
    .innerJoin('crew_assignment as assignment', 'assignment.id', 'request.assignment_id')
    .leftJoin('crew as crew', 'crew.id', 'assignment.crew_id')
    .leftJoin('account as requester', 'requester.id', 'request.requested_by')
    .leftJoin('account as decider', 'decider.id', 'request.decided_by')
    .select([
      'request.id as id',
      'request.reason_code as reasonCode',
      'request.proposal as proposal',
      'request.status as status',
      'request.note as note',
      'request.decision as decision',
      'request.decided_at as decidedAt',
      'request.response as response',
      'request.requested_at as requestedAt',
      'requester.full_name as requesterName',
      'decider.full_name as deciderName',
      'crew.name as crewName',
    ])
    .where('request.task_id', '=', String(taskId))
    .orderBy('request.requested_at', 'desc')
    .orderBy('request.id', 'desc')
    .executeTakeFirst();
  return row ? { ...row, id: Number(row.id) } : null;
}

function dateTime(value: Date | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? '00';
  return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}`;
}

function quantity(value: number | null, unit: string | null): string {
  if (value === null) return '';
  return `${value.toLocaleString('vi-VN')}${unit ? ` ${unit}` : ''}`;
}
