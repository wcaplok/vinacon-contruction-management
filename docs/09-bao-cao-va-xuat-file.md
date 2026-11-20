# 09. Báo cáo, truy vết, xuất file (FR-44–FR-50)

Quy tắc chung (SRS 3.2.16): chỉ dữ liệu trong phạm vi quyền; dữ liệu chưa có hiện "Chưa có", không tự điền; Công việc Đã hủy không tính vào tỷ lệ tiến độ và PPC; mọi số bấm được, mở danh sách Công việc tạo nên số đó (GD-10) bằng cách chuyển sang MH-W25 (Web) hoặc MH-M17 (Mobile) với bộ lọc tương ứng.

## 1. Bảng tổng quan – `OVERVIEW` (FR-44)

Phạm vi: dự án; lọc hạng mục, khu vực; Điều phối viên mặc định khu vực phụ trách. Số liệu tính lúc mở.

| Chỉ số | Cách tính | Bộ lọc mở danh sách |
|---|---|---|
| Số Công việc theo trạng thái | `count(*) GROUP BY status` trên `task` (gồm cả Đã hủy, hiện riêng) | `status` |
| Tỷ lệ Hoàn tất theo khu vực | `COMPLETED ÷ (tổng − CANCELLED)` theo `area_id` | `areaId`, `status=COMPLETED` |
| Công việc quá hạn | `v_task_tracking.is_overdue` | `warning=OVERDUE` |
| Vướng mắc đang mở theo cấp; số quá hạn | `issue.status <> 'CLOSED'` theo `level`; quá hạn: `handler_since < now() − issue_resolve_hours` (NEW, IN_PROGRESS) hoặc `resolved_at < now() − issue_resolve_hours` (RESOLVED) | danh sách vướng mắc |
| Hàng chờ QC, thời gian chờ lâu nhất | `v_inspection_queue`: `count(*)`, `max(waiting_hours)` | MH-W20 / MH-M13 |
| Tỷ lệ Đạt ở lần kiểm đầu của tuần | `v_first_inspection` có `recorded_at` trong tuần hiện tại (thứ Hai–Chủ nhật, giờ VN): `PASS ÷ tổng` | danh sách Công việc của các lần kiểm đó |

## 2. Báo cáo tiến độ – `REPORT_PROGRESS` (FR-45)

| Kỳ | Nội dung |
|---|---|
| Ngày | Công việc có hoạt động trong ngày (có dòng `task_status_history`, `progress_update`, `daily_log`, `issue`, `inspection` trong ngày); tiến độ; nhật ký (dùng chung với `DAILY_LOGS`); vướng mắc phát sinh; lần kiểm |
| Tuần, tháng | Số Công việc theo trạng thái cuối kỳ; số Thi công xong đúng hạn và trễ hạn theo hạn hiệu lực; PPC từng tuần |

PPC tuần = `ppc(projectId, weekStart, areaId, crewId, workTypeId)` (002 M19). Tuần bắt đầu thứ Hai. Định nghĩa (SRS FR-45 (3)): số Công việc có hạn trong tuần đạt Thi công xong đúng hạn ÷ tổng số Công việc có hạn trong tuần; hạn = hạn hiệu lực tại đầu tuần (Công việc lập trong tuần lấy hạn lúc lập) cộng số ngày Tạm dừng trong tuần; đổi hạn trong tuần không làm đổi PPC tuần đó; Thi công xong tính theo lần báo đầu tiên không bị rút lại, theo thời điểm ghi trên máy. Kiểm thử TC-45: 10 Công việc có hạn trong tuần, 7 đúng hạn → 70,0%.

Đúng hạn / trễ hạn trong kỳ: Công việc có lần báo Thi công xong đầu tiên không bị rút lại nằm trong kỳ; đúng hạn khi ngày báo ≤ hạn hiệu lực tại thời điểm báo (`task_value_at(id, 'due_date', t) + task_value_at(id, 'suspended_days', t)`).

## 3. Báo cáo chất lượng – `REPORT_QUALITY` (FR-46)

| Chỉ số | Cách tính |
|---|---|
| Tỷ lệ Đạt ở lần kiểm đầu | Trên `v_first_inspection` (đã bỏ lần kiểm NOT_APPLIED): số mốc Đạt ngay lần đầu ÷ số mốc đã kiểm ít nhất một lần; nhóm theo Tổ (`crew_id` của lần kiểm), Loại công việc, khu vực, loại mốc |
| Số lần làm lại theo Tổ | Số lần kiểm FAIL (`apply_status <> 'NOT_APPLIED'`), tính cho `inspection.crew_id`; **trừ** lần FAIL có vướng mắc `inspection_id` trỏ tới, `external_cause = true`, `status = 'CLOSED'` (RL-18) – các lần này hiện ở cột riêng "Do nguyên nhân ngoài Tổ" |
| Thời gian chờ kiểm | Với `inspection_request` đã INSPECTED: `inspection.received_at − queued_at` (giờ); trung bình, lớn nhất |
| Danh sách lần Không đạt | Mỗi lần: Công việc, mốc, tiêu chí lỗi, mô tả, Tổ, người kiểm, thời điểm, ảnh (mở được), cờ nguyên nhân ngoài Tổ |
| Theo tuần | Các chỉ số trên theo tuần trong khoảng |

## 4. Báo cáo vướng mắc – `REPORT_ISSUES` (FR-47)

| Chỉ số | Cách tính |
|---|---|
| Số theo loại, cấp, trạng thái | `issue` có `recorded_at` trong khoảng |
| Thời gian xử lý | `closed_at − recorded_at` của vướng mắc Đã đóng: trung bình, lớn nhất (giờ) |
| Đang mở quá hạn | Như mục 1 |
| Số lần chuyển cấp | `escalation_count` (002 M15) |
| Vướng mắc theo Công việc trễ hạn | Vướng mắc của Công việc `is_overdue` hoặc Thi công xong trễ hạn trong khoảng |

## 5. Truy vết – `TASK_TIMELINE` (FR-48)

Gộp các nguồn, sắp theo thời điểm (thời điểm ghi trên máy nếu có, rồi thời điểm máy chủ):

| Nguồn | `kind` | Tiêu đề |
|---|---|---|
| `task_status_history` | STATUS | `TRANSITION_ACTION_LABEL[action]` + "→ " + nhãn trạng thái đích; `reason` |
| `crew_assignment` | ASSIGNMENT | "Giao <Tổ>", "Tiếp nhận", "Thu hồi khỏi <Tổ>" |
| `checklist_result` (qua `audit_log`) | CHECKLIST | "Rà điều kiện: <mục> – Đạt/Chưa đạt/Được miễn" |
| `start_exception` | EXCEPTION | "Xin ngoại lệ", "Duyệt/Không duyệt ngoại lệ" |
| `review_request` | REVIEW | "Yêu cầu xem xét: <lý do>", "Xét: <quyết định>" |
| `progress_update` | PROGRESS | "Cập nhật tiến độ <bước>" (+ khối lượng); `is_applied = false` ghi "không áp dụng" |
| `daily_log` | LOG | Nội dung; dòng đính chính ghi "Đính chính" |
| `inspection` | INSPECTION | "Kiểm <mốc>: Đạt/Không đạt" (+ nhãn cách áp dụng khi khác APPLIED) |
| `issue` (qua `audit_log`) | ISSUE | "Vướng mắc: <nội dung> – <trạng thái>" |
| `crew_report` | CREW_REPORT | "Gửi báo cáo cấp tổ lần <n>" (+ "gửi thay"), "Yêu cầu xem lại" |
| `audit_log` của `task` không đổi trạng thái | CHANGE | "Đổi lịch, hạn, nội dung" với giá trị cũ → mới |

Người thực hiện: họ tên + vai trò lúc thao tác (`audit_log.actor_role`); tác vụ nền ghi "Hệ thống". Tài khoản đã khóa vẫn hiện đủ (RL-19).

## 6. Lịch sử thay đổi – `AUDIT_LOG` (FR-49)

Đọc `audit_log`. Tên đối tượng theo tên thực thể tiếng Việt (bảng docs/02 mục 6); tên trường theo nhãn ô nhập của màn hình hoặc chú thích cột trong `comments.sql`; thao tác `INSERT` Tạo, `UPDATE` Sửa, `DELETE` Xóa, hoặc nhãn của `app.action` khi có. Không bao giờ hiện mật khẩu (trigger đã bỏ). Quản trị viên chỉ thấy dòng có `project_id IS NULL` hoặc đối tượng cấp công ty (`account`, `crew`, `crew_member`, `trade`, `project`).

Chi tiết lịch sử hiển thị tham chiếu Dự án, Khu vực, Hạng mục, Tổ, Loại công việc, Công việc bằng mã và tên; tài khoản bằng họ tên, thành viên dự án bằng họ tên và vai trò. Tra cứu theo các ID trong trang lịch sử đã lọc quyền; nếu thực thể không còn thì giữ ID để vẫn tra được bản ghi gốc. Tên tham chiếu là tên hiện tại, dữ liệu lịch sử gốc không đổi. Ngày giờ, gồm Hiệu lực từ/đến, hiển thị `HH:mm dd/mm/yyyy` theo giờ Việt Nam; giá trị trống hiển thị `—`.

## 7. Xuất file – FR-50

**Excel** (`exceljs`): một trang tính cho mỗi báo cáo. Hàng 1 ghi "Xuất bởi <họ tên>, lúc <hh:mm dd/mm/yyyy>". Các hàng tiếp theo ghi tên báo cáo, dự án và phạm vi xuất bằng nhãn tiếng Việt. Tệp Tổng quan trình bày các chỉ số trên màn hình trước, sau đó là các bảng theo trạng thái, cấp vướng mắc và khu vực. Ngày hiển thị theo `dd/mm/yyyy`. Tỷ lệ có dữ liệu là ô số định dạng phần trăm. Tên tệp theo mẫu `<mã dự án>_<tên báo cáo không dấu>_<yyyymmdd-hhmm>.xlsx`, theo giờ Việt Nam.

**PDF phiếu kết quả một lần kiểm** (`pdfkit`, phông serif nhúng): khổ A4 dọc, nền trắng, đường kẻ đen; đầu trang hai cột có tên công ty, quốc hiệu, địa điểm dự án và ngày xuất theo giờ Việt Nam chỉ in ở trang đầu; trang tiếp diễn không lặp tên công ty, quốc hiệu hoặc tiêu đề phiếu. Renderer ưu tiên Times New Roman trong `apps/api/assets/fonts/`, kế đến dò đúng family/style qua Fontconfig, cuối cùng dùng Liberation Serif đi kèm kho mã. Lưới thông tin ghi dự án, Công việc, khu vực, Hạng mục, Loại công việc, Tổ, mã lần kiểm, lần kiểm trước (nếu có), mốc Trước/Sau thi công, hình thức kiểm đầu/kiểm lại/kiểm bổ sung, số lần áp dụng, người kiểm và các thời điểm riêng biệt. Số lần bằng 0 ghi “Không tính vào số lần kiểm áp dụng”. Bảng kẻ ô gồm STT, tiêu chí, căn cứ/yêu cầu, kết quả, mô tả lỗi/ghi chú và số ảnh gắn tiêu chí; không có cột giá trị đo vì `criterion_result` hiện không lưu số đo. Bảng dài lặp tiêu đề khi sang trang. Kết luận lần kiểm, nhãn áp dụng lấy từ `APPLY_STATUS_LABEL` (APPLIED không in nhãn), trạng thái Công việc tại thời điểm xuất lấy từ `TASK_STATUS_LABEL`; ảnh JPEG/PNG tối đa hai ảnh một hàng, có số tham chiếu, chú thích và giờ chụp, WebP ghi chú mở bản gốc trong hồ sơ điện tử. Cuối phiếu có nhận xét, vùng ký trống QC/Tổ trưởng, thông tin người xuất và số trang; tên QC chỉ nằm ở thông tin người kiểm, không tự điền vào vùng ký.

**PDF biểu mẫu Công việc** (`EXPORT_TASK_FORM_PDF`, chỉ Web cho Quản lý dự án, Điều phối viên, QC): tải từ MH-W16, không thêm màn hình. Đủ 11 mã trong `TASK_FORM_PDF_TYPES`; mỗi PDF được dựng bằng text và nét vector trên trang A4 trắng (không nhúng ảnh scan). Tiêu đề, nhãn, dòng điền, checkbox, bảng và vùng chữ ký là thành phần PDF thật; dữ liệu rỗng để trống, bảng không cắt hàng và nội dung dài được chuyển trang. Renderer ưu tiên `TimesNewRoman-Regular.ttf`/`TimesNewRoman-Bold.ttf` trong `apps/api/assets/fonts/`, kế đến dò đúng family/style qua Fontconfig trên Linux; chỉ fallback Liberation Serif khi máy chạy API không có TNR. Máy chạy API cần cài Times New Roman hoặc cung cấp hai asset trên; TTF không được thêm vào kho mã. Phiếu kiểm tra chất lượng dùng lần kiểm gần nhất và kết quả tiêu chí nếu có, nếu không vẫn xuất thông tin Công việc, mốc và tiêu chí danh mục. Phiếu yêu cầu xem xét lấy lý do, đề xuất, quyết định/phản hồi và Tổ từ phân công liên kết; không tự suy ra ngày bắt đầu mới, hạn mới hoặc Tổ mới vì các trường này không có trong `review_request`.

Các JPG scan gốc được giữ nguyên tại `apps/api/assets/form-templates/` chỉ để đối chiếu, không dùng trong file xuất. DOCX Phiếu báo cáo cấp Tổ xác nhận trang A4, cỡ Times New Roman 11,5 pt, bảng lần kiểm 5 cột × 3 dòng. Bố cục native cần được rà trực quan từng mẫu với scan/DOCX trước khi xác nhận tương đương; không dùng ảnh nền để giả lập biểu mẫu.

## 8. Hiệu năng (NFR-01)

Báo cáo một dự án ≤ 5 giây với quy mô AS-11 (2.000 Công việc mỗi dự án). Các chỉ mục đã có trong `001`; nếu một truy vấn chậm, thêm chỉ mục bằng migration mới, không đổi công thức.
