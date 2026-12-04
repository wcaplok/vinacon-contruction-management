# 05. Trạng thái và nút

## 1. Máy trạng thái

| Đối tượng | Trạng thái | Chuyển đổi | Nơi chặn | Bản sao cho app |
|---|---|---|---|---|
| Công việc | 11 (`TASK_STATUSES`) | 17 dòng, 39 cặp (`task_transition_rule`) | `fn_task_status_before` (001, thay ở 002 M08) | `TASK_TRANSITIONS` |
| Vướng mắc | 4 | 5 | `fn_issue` (002 M15) | `ISSUE_TRANSITIONS` |
| Dự án | 4 | 6 cặp | `fn_project_status` (002 M02) | — |
| Phiên bản danh mục | 4 | DRAFT→PENDING→EFFECTIVE→SUPERSEDED, PENDING→DRAFT | `fn_catalog_version` | — |
| Yêu cầu xem xét | PENDING, DECIDED, WITHDRAWN | — | CHECK `ck_rr_*` | — |
| Ngoại lệ | PENDING, APPROVED, REJECTED, WITHDRAWN, EXPIRED | — | CHECK `ck_ex_*` | — |
| Yêu cầu kiểm | WAITING, ON_HOLD, INSPECTED, WITHDRAWN | — | CHECK `ck_ir_*` | — |

Kiểm thử `transitions.test.ts` đọc `task_transition_rule` từ CSDL và so từng dòng với `TASK_TRANSITIONS`; lệch là hỏng bản dựng.

Hai quy ước của SRS 3.6.1 phải giữ trong mọi màn hình và báo cáo:

- **Kết quả kiểm khác trạng thái.** Đạt, Không đạt là kết luận của một lần kiểm; Đạt, Yêu cầu làm lại là trạng thái Công việc và chỉ mốc sau thi công quyết định.
- **Mốc trước thi công không đổi trạng thái**, chỉ mở hoặc chặn Bắt đầu.

## 2. `allowedActions` – nút do máy chủ tính

Truy vấn `TASK` và `MY_CREW_TASKS` trả `allowedActions` (dạng `AllowedAction` ở `dto.ts`). Giao diện vẽ đúng danh sách này: nút có `primary` là nút chính của thẻ (GD-01), các nút còn lại vào menu Thao tác; nút `enabled = false` vẫn hiện, kèm `disabledReason` ngay cạnh và danh sách `blockers` (TP-05).

```ts
// apps/api/src/services/task-actions.ts (thuật toán bắt buộc)
export async function computeTaskActions(trx, ctx: RequestCtx, task: TaskRow): Promise<AllowedAction[]> {
  const facts = await loadTaskFacts(trx, task, ctx);        // một lần, đủ cho mọi điều kiện ở mục 3
  const roles = rolesOf(ctx, task);                          // vai trò hiệu lực đối với Công việc này (docs/03)
  const out: AllowedAction[] = [];
  for (const rule of TASK_ACTION_RULES) {
    if (!rule.statuses.includes(task.status)) continue;
    if (!rule.channels.includes(ctx.channel)) continue;
    const role = rule.roles.find((r) => roles.has(r));
    if (!role) continue;
    if (!(rule.visibleIf ?? []).every((c) => CONDITIONS[c](facts))) continue;
    const failed = (rule.enabledIf ?? []).find((c) => !CONDITIONS[c](facts));
    if (out.some((a) => a.action === rule.action)) continue;  // một người nhiều vai trò: không lặp nút
    out.push({
      action: rule.action, label: rule.label, command: rule.command, screen: rule.screen ?? null,
      primary: rule.primary === true, enabled: !failed,
      disabledReason: failed ? DISABLED_REASON[failed] : null,
      blockers: failed === 'START_READY' ? facts.startBlockers : failed === 'COMPLETE_READY' ? facts.completeBlockers : [],
    });
  }
  return out;
}
```

`rolesOf(ctx, task)` cho một Công việc:

| Vai trò | Có khi |
|---|---|
| `PROJECT_MANAGER`, `QC` | Có vai trò đó trong dự án |
| `COORDINATOR` | Có vai trò Điều phối viên và khu vực của Công việc thuộc khu vực phụ trách. Điều phối viên ngoài khu vực chỉ xem (không có nút), trừ Ghi nhật ký, Ghi vướng mắc (phạm vi dự án) |
| `CREW_LEADER` | Là Tổ trưởng của Tổ đang giữ Công việc (phạm vi `CREW_OF_TASK`) |

## 3. Điều kiện (`TASK_ACTION_CONDITIONS`)

Mỗi điều kiện cài đặt đúng một lần trong `CONDITIONS` của `services/task-actions.ts`, đọc từ `facts`:

| Điều kiện | Cách tính | Câu khi khóa (`DISABLED_REASON`) |
|---|---|---|
| `NEVER_ASSIGNED` | Không có dòng `crew_assignment` nào của Công việc | — |
| `EVER_ASSIGNED` | Có ít nhất một dòng `crew_assignment` | — |
| `PROJECT_ACTIVE` | `project.status = 'ACTIVE'` | "Dự án đang chuẩn bị hoặc tạm dừng; chưa giao được Công việc" |
| `PROJECT_NOT_CLOSED` | `project.status <> 'CLOSED'` | "Dự án Đã kết thúc; mở lại dự án trước" |
| `HAS_PENDING_REVIEW` / `NO_PENDING_REVIEW` | Có / không có `review_request` PENDING | — |
| `HAS_PENDING_EXCEPTION` | Có `start_exception` PENDING | — |
| `NO_PENDING_EXCEPTION` | Không có `start_exception` PENDING | — |
| `HAS_REQUESTABLE_BEFORE_POINT` | Có mốc BEFORE mà `latest_conclusion` khác PASS và không có `inspection_request` WAITING, ON_HOLD | — |
| `HAS_WAITING_BEFORE_REQUEST` | Có `inspection_request` BEFORE ở WAITING | — |
| `HAS_WAITING_REQUEST` | Có `inspection_request` WAITING bất kỳ (QC dùng; kiểm bổ sung cũng tính) | — |
| `WITHDRAW_DONE_ALLOWED` | Dòng `task_status_history` gần nhất có `to_status = 'CONSTRUCTION_DONE'` và `action IN ('REPORT_DONE', 'REPORT_FIXED', 'REOPEN')` không phải `REOPEN`, và không có `inspection.received_at` sau thời điểm đó | — |
| `REOPENED_AND_CREW_GONE` | Có dòng `REOPEN` trong lịch sử và Tổ của phân công hiệu lực đã rút khỏi dự án (`project_crew.left_on` có giá trị) hoặc Tổ `INACTIVE` | — |
| `CREW_STILL_PRESENT` | Ngược lại của điều kiện trên về Tổ: Tổ còn trong dự án và `ACTIVE` | — |
| `NOT_OWN_CREW` | Người xem không phải Tổ trưởng hiệu lực của Tổ đang giữ Công việc | "Bạn đang là Tổ trưởng của Tổ thực hiện; không tự kiểm, không tự xác nhận (RL-05)" |
| `START_READY` | `start_blockers(task)` rỗng | "Còn N điều kiện chưa đủ" + `blockers` |
| `COMPLETE_READY` | `complete_blockers(task, người xem)` rỗng | "Còn N mục phải xử lý trước" + `blockers` |
| `AREA_HAS_COORDINATOR` | Có `area_assignment` hiệu lực của Điều phối viên tài khoản Hoạt động cho khu vực | "Khu vực không còn Điều phối viên phụ trách; hãy phân người phụ trách trước." |

`Blocker` lấy từ hàm CSDL và điền thêm `todo`, `screen` theo bảng:

| `kind` | `description` | `todo` | `screen` |
|---|---|---|---|
| `CHECKLIST` | "<Nhóm> – <nội dung mục>: Chưa đạt" | "Rà lại điều kiện hoặc xin ngoại lệ (trừ mục an toàn)" | MH-M03 |
| `PREDECESSOR` | "Việc tiền nhiệm – <mã> <tên>: <trạng thái>" | "Chờ việc tiền nhiệm Hoàn tất, hoặc xin ngoại lệ khi việc đó đã Thi công xong" | MH-M02 của việc tiền nhiệm |
| `BEFORE_POINT` | "Mốc kiểm trước thi công – <tên mốc>: chưa có kết quả Đạt" | "Yêu cầu QC kiểm mốc" | MH-M03 |
| `OPEN_ISSUE` | "<nội dung> (<trạng thái>)" | "Xử lý và đóng vướng mắc" | MH-W19 / MH-M10 |
| `SUPPLEMENTARY_REQUEST` | "Yêu cầu kiểm bổ sung chưa có kết quả" | "Chờ QC ghi kết quả" | — |
| `SELF_CONFIRM` | "Bạn đang là Tổ trưởng của Tổ thực hiện" | "Điều phối viên khác xác nhận" | — |

Câu tổng của hộp từ chối theo mẫu 4.3, ví dụ: "Chưa bắt đầu được K1-002 Đổ bê tông móng Khu 1. Còn thiếu 3 điều kiện: …".

## 4. Thẻ Công việc (TP-03) và cảnh báo (TP-08)

Từ một dòng `v_task_tracking` (002 M18) cộng `task`, `area`:

| Trường | Nguồn |
|---|---|
| `warnings.overdue`, `warnings.dueSoon` | `is_overdue`, `is_due_soon` (trạng thái Chưa phân tổ đến Đang thực hiện; theo hạn hiệu lực, RL-15; ngưỡng sắp đến hạn của Công việc = min(ngưỡng dự án, số ngày làm − 1), không âm, migration 003) |
| `warnings.blockingIssue` | `oldest_blocking_content`, `oldest_blocking_days` khi `open_blocking_issues > 0` |
| `warnings.attention` | `acceptance_overdue` → `ACCEPTANCE_OVERDUE`; `inspection_wait_overdue` → `INSPECTION_WAIT_OVERDUE`; `consecutive_fail_reached` → `CONSECUTIVE_FAIL` |
| Hạn hiển thị (GD-14) | `effective_due_date`; khi `suspended_days > 0` thêm "(gốc <due_date>, dừng <n> ngày)" |
| `firstDefect` | Ở REWORK_REQUIRED: lần kiểm FAIL gần nhất, tiêu chí FAIL có `sort_order` nhỏ nhất |
| `suspendReason` | Ở SUSPENDED: `reason` của dòng SUSPEND gần nhất |
| `cardNote` | `CREW_CARD_NOTE[status]` ("Chờ QC kiểm", "Chờ xác nhận") |

Màu nhãn: `TASK_STATUS_COLOR`; cảnh báo Quá hạn đỏ, ba loại còn lại cam; luôn kèm chữ (3.3).

## 5. Thông báo đi thẳng tới nút (GD-11)

`notification.object_type`, `object_id` → màn hình theo kênh:

| object_type | Web | Mobile |
|---|---|---|
| `task` | MH-W16 | MH-M02 (Tổ trưởng: MH-M01 cuộn tới thẻ) |
| `review_request` | MH-W17 | MH-M18 |
| `start_exception` | MH-W18 | MH-M19 |
| `inspection_request` | MH-W20 | MH-M14 (QC) |
| `inspection` | MH-W16 thẻ Kiểm tra | MH-M07 (Tổ trưởng), MH-M02 (người khác) |
| `issue` | MH-W19 | MH-M10 |
| `catalog_version` | MH-W12 | — (chỉ hiện nội dung) |
| `crew`, `account` | MH-W03 / MH-W01 | — (chỉ hiện nội dung) |

Người nhận không có truy vấn đọc đối tượng (ví dụ Quản lý dự án nhận `REVIEW_OVERDUE`, Điều phối viên nhận `EXCEPTION_REQUESTED`, `INSPECTION_REQUESTED`) thì mở chi tiết Công việc liên quan (MH-W16 / MH-M02). Không còn quyền xem cả Công việc, hoặc đối tượng không gắn Công việc (`account`, `crew` với người không phải Quản trị viên) thì `target = null` và chỉ hiện nội dung (GD-11).
