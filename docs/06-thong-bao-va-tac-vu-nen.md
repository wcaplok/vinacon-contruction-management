# 06. Thông báo và tác vụ nền (FR-51, FR-19 (4), FR-20 (4), FR-32, FR-33, FR-37 (4), FR-40; NFR-02, NFR-03)

## 1. Tạo thông báo

`services/notify.ts` là nơi duy nhất ghi bảng `notification`:

```ts
export async function notify(trx: Trx, event: EventCode, ref: NotifyRef): Promise<void>
// ref: { taskId?, issueId?, reviewRequestId?, exceptionId?, inspectionId?, requestId?, versionId?, crewId?, accountId?,
//        vars?: Record<string, string | number> }   // biến thêm cho câu: reason, hours, count…
```

Các bước:

1. `EVENTS[event]` cho người nhận, nhóm đẩy, đối tượng, mẫu câu.
2. `services/recipients.ts` quy từng nhóm `RECIPIENTS` (19 nhóm) ra danh sách tài khoản **theo vai trò hiệu lực tại thời điểm gửi** (FR-51 (1)), bỏ tài khoản `LOCKED`, bỏ người gây ra sự kiện (`ctx.accountId`) trừ khi họ là người nhận duy nhất cần hành động.
3. Điền mẫu câu bằng dữ liệu thật (mã, tên Công việc, Tổ, ngày dd/mm/yyyy, nhãn tiếng Việt từ `labels.ts`). Câu ≤ 500 ký tự.
4. Mỗi người nhận một dòng `notification(recipient_id, project_id, event_code, object_type, object_id, content, needs_push)`, `needs_push = true` khi người đó thuộc nhóm `push` của sự kiện.
5. Cùng giao dịch với lệnh: lệnh hủy thì thông báo cũng không có.

Thông báo không đổi trạng thái của đối tượng nào (BR-16, FR-51 (2)).

Trên MH-C03, người dùng lọc **Tất cả** hoặc **Chưa đọc**; nếu tham gia từ hai dự án trở lên, có thể lọc thêm theo dự án hoặc chọn **Mọi dự án**. Bộ lọc dự án áp dụng đồng thời cho danh sách, số chưa đọc và lệnh đánh dấu tất cả. Danh sách mới nhất trước, chia nhóm **Hôm nay**, **Hôm qua**, **Trước đó**; trong hôm nay mỗi dòng hiện phút/giờ tương đối, thông báo từ ngày trước hiện ngày giờ đầy đủ. Web rê chuột hoặc Mobile nhấn giữ để xem ngày giờ đầy đủ. Web hiện nút dấu kiểm **Đánh dấu đã đọc** khi rê chuột lên một thông báo chưa đọc; Mobile cho phép vuốt sang trái để hiện nút **Đã đọc** hoặc nhấn giữ để xem thời gian và mở lựa chọn đánh dấu đã đọc. Các thao tác riêng chỉ cập nhật thông báo được chọn, không mở đối tượng. Mở thông báo vẫn đánh dấu đã đọc rồi điều hướng tới đối tượng; nếu không còn quyền hoặc đối tượng không tồn tại, hiển thị **Bạn không còn quyền xem mục này** thay cho lỗi hoặc màn hình trống.

**Đánh dấu tất cả đã đọc** cập nhật mọi thông báo chưa đọc trong dự án đang lọc, kể cả các trang chưa mở; khi chọn **Mọi dự án**, cập nhật trên toàn tài khoản. Sau khi lưu, lệnh đánh dấu riêng hoặc tất cả phát tín hiệu làm mới truy vấn cho mọi phiên của chính tài khoản đó; bộ đếm chuông luôn tính mọi dự án, còn danh sách và số chưa đọc tuân theo bộ lọc dự án. `read_at` chỉ phục vụ hiển thị và lọc, không thay đổi điều kiện nhắc hoặc cấp vướng mắc.

Ứng dụng nhận tín hiệu SSE để cập nhật ngay; riêng truy vấn thông báo làm mới mỗi 30 giây khi ứng dụng đang mở để bù trường hợp các yêu cầu Worker chạy trên tiến trình khác.

## 2. Người nhận (`services/recipients.ts`)

| Nhóm | Truy vấn |
|---|---|
| `CREW_LEADER` | Tổ trưởng hiệu lực của Tổ trong phân công hiệu lực, chỉ khi Tổ còn trong dự án (`project_crew.left_on IS NULL`) và `ACTIVE` |
| `OLD_CREW_LEADER` | Tổ trưởng của Tổ trong phân công vừa thu hồi (đọc trước khi thu hồi) |
| `ASSIGNER` | `crew_assignment.assigned_by` của phân công hiệu lực |
| `AREA_COORDINATORS` | Điều phối viên có `area_assignment` hiệu lực cho khu vực của Công việc; không có ai thì mọi Quản lý dự án hiệu lực |
| `PROJECT_MANAGERS`, `PROJECT_QCS` | Thành viên dự án hiệu lực với vai trò tương ứng |
| `PROJECT_QCS_IF_WAITING` | `PROJECT_QCS` khi Công việc có `inspection_request` WAITING hoặc ON_HOLD (đọc trước khi lệnh đổi chúng) |
| `REQUESTER` | `start_exception.requested_by` |
| `REVIEW_CREW_LEADER` | Tổ trưởng hiện tại của Tổ trong `review_request.assignment_id` (đọc trước khi thu hồi) |
| `ISSUE_HANDLER`, `ISSUE_PREVIOUS_HANDLER` | `issue.handler_id` sau, trước khi đổi |
| `ISSUE_REPORTER` | `reporterRightsHolders(issue)` (docs/02 mục 5.6) |
| `DEPENDENT_CREW_LEADERS` | Tổ trưởng của các Công việc nhận Công việc này làm việc tiền nhiệm, đang ở AWAITING_ACCEPTANCE hoặc ACCEPTED, mà mọi việc tiền nhiệm đã COMPLETED |
| `DEPENDENT_AREA_COORDINATORS` | Điều phối viên phụ trách khu vực của các Công việc phụ thuộc (khi hủy: mọi Công việc phụ thuộc; khi mở lại: Công việc phụ thuộc đã bắt đầu) |
| `NEW_CREW_LEADER` | Tài khoản Tổ trưởng mới |
| `COORDINATORS_OF_CREW_TASKS` | Điều phối viên phụ trách khu vực của các Công việc mở của Tổ |
| `MANAGERS_OF_HOLDINGS` | Quản lý dự án của các dự án có việc người bị khóa đang giữ |
| `RECORDER` | Người đã ghi dữ liệu ngoại tuyến |
| `CATALOG_DRAFTER` | `catalog_version.drafted_by` |

## 3. Thông báo đẩy (NFR-03)

- Tác vụ `push-sender` chạy mỗi 30 giây (tách khỏi chu kỳ 5 phút để đạt ≤ 1 phút): lấy `notification` có `needs_push AND pushed_at IS NULL AND push_error IS NULL`, tạo trong 24 giờ qua; với mỗi dòng lấy `push_token` của mọi phiên Mobile đang mở của người nhận, gộp các phiên có cùng token để mỗi thiết bị chỉ nhận một lần; gửi qua Expo Push (`expo-server-sdk`, gom 100 tin một lượt).
- Gửi được: `pushed_at = now()`. Không có phiên Mobile có `push_token` hoặc Expo báo lỗi vĩnh viễn (`DeviceNotRegistered`): `push_error` = lý do (thông báo vẫn ở trong ứng dụng, FR-51 (4)). Lỗi tạm thời: để lần sau, quá 3 lần thì ghi `push_error`.
- Dữ liệu gửi kèm: `{ notificationId, objectType, objectId, projectId }` để app mở thẳng đối tượng (GD-11). Tiêu đề: tên dự án; phụ đề: nhãn loại việc theo `event_code` (`eventSubtitles` trong `push-sender.ts`); nội dung: `content`.
- Trường bắt buộc để thông báo hiện trên thanh thông báo của điện thoại: `channelId: 'default'` (Android 8+ chặn im lặng nếu tin nhắn không trỏ tới kênh đã tạo trong app), `sound: 'default'`, `priority: 'high'` (Android chỉ bật heads-up khi ưu tiên cao). Phía app: `setNotificationHandler` đặt ở phạm vi module trong `PushNotificationService.tsx` (không trong `useEffect`, để kịp khi app khởi động từ thông báo) với `priority: MAX`; kênh Android tạo trong effect riêng, không phụ thuộc việc đăng ký token thành công; `app.json` khai `defaultChannel: "default"` cho plugin `expo-notifications`.

## 4. Tác vụ định kỳ

Production dùng Cloudflare Cron Triggers: `PUSH_SENDER` mỗi phút (đạt NFR-03 ≤ 1 phút), các tác vụ còn lại mỗi 5 phút (đạt NFR-02 ≤ 15 phút). `jobs/worker-jobs.ts` gọi cùng các hàm tác vụ như `jobs/scheduler.ts`; Node.js cục bộ dùng `node-cron`. Mỗi tác vụ chạy trong `withAction({ accountId: null, actingRole: 'SYSTEM' }, '<MÃ>', …)`, xử lý từng dự án `ACTIVE`, đọc ngưỡng từ `project_threshold`. Không chạy thêm scheduler thứ hai trên một môi trường production.

**Chống nhắc lặp**: trước khi tạo một thông báo nhắc, kiểm đã có `notification` cùng `event_code`, `object_type`, `object_id` tạo sau mốc bắt đầu của tình huống (cột "Mốc" dưới). Có rồi thì chỉ nhắc lại khi lần nhắc trước đã cũ hơn một khoảng bằng chính ngưỡng (Cần xác thực khi khảo sát thực tế: SRS không quy định chu kỳ nhắc lại; FR-15 (3) "nhắc đã gửi không tính lại").

| Mã tác vụ | FR | Điều kiện | Mốc | Việc làm | Sự kiện |
|---|---|---|---|---|---|
| `REMIND_ACCEPTANCE` | FR-19 (4) | Công việc AWAITING_ACCEPTANCE, `assigned_at` cũ hơn `acceptance_wait_hours` | `assigned_at` | Thông báo | `ACCEPTANCE_OVERDUE` |
| `REMIND_REVIEW` | FR-20 (4) | `review_request` PENDING cũ hơn `review_wait_hours` | `requested_at` | Thông báo | `REVIEW_OVERDUE` |
| `REMIND_INSPECTION` | FR-37 (4) | `inspection_request` WAITING, `queued_at` cũ hơn `inspection_wait_hours` | `queued_at` | Thông báo | `INSPECTION_WAIT_OVERDUE` |
| `ESCALATE_ISSUES` | FR-32 | Vướng mắc NEW, IN_PROGRESS có `handler_since` cũ hơn `issue_resolve_hours` | `handler_since` | Cấp CREW → COORDINATION, COORDINATION → PROJECT (lên đúng một cấp mỗi lần): `setAction('ISSUE_AUTO_ESCALATE', 'Quá thời gian xử lý')`, `level`, `handler_id = handlerFor(cấp mới)`; cấp PROJECT thì chỉ nhắc lại | `ISSUE_ESCALATED` hoặc `ISSUE_OVERDUE` |
| `REMIND_ISSUE_CONFIRM` | FR-32 (3) | Vướng mắc RESOLVED có `resolved_at` cũ hơn `issue_resolve_hours` | `resolved_at` | Nhắc người ghi nhận | `ISSUE_CONFIRM_OVERDUE` |
| `MARK_DUE` | FR-33 (3) | `v_task_tracking.is_due_soon` hoặc `is_overdue` | đầu ngày (`vn_today()`) | Mỗi Công việc mỗi ngày tối đa một thông báo sắp đến hạn và một thông báo quá hạn | `TASK_DUE_SOON`, `TASK_OVERDUE` |
| `PUSH_SENDER` | FR-51 | mục 3 | — | Gửi đẩy | — |

Cảnh báo Không đạt lặp lại (FR-40) không phải tác vụ định kỳ: `INSPECTION_RECORD` kiểm ngay sau khi ghi lần Không đạt.

Bảng theo dõi và tổng quan tính cảnh báo trực tiếp từ `v_task_tracking` lúc mở, nên Công việc quá hạn hiện cho Quản lý dự án ngay trong ngày (NFR-02) mà không phụ thuộc tác vụ.

## 5. Kiểm thử (TC-51, TC-55, TC-56)

- `notify.test.ts`: với mỗi mã trong `EVENTS`, dựng tình huống tối thiểu, kiểm đúng người nhận, đúng `needs_push`, câu không còn `{biến}` chưa điền.
- `jobs.test.ts`: đặt ngưỡng 1 giờ, lùi `handler_since` 2 giờ, chạy `ESCALATE_ISSUES` một lần: cấp tăng một, có thông báo cho người cũ và mới; chạy lần hai ngay sau: không tạo thông báo trùng.
- Đo NFR-03 bằng `created_at` và `pushed_at`.
