# 10. Kiểm thử

## 1. Bốn tầng

| Tầng | Công cụ | Chạy khi | Phải đạt |
|---|---|---|---|
| Hợp đồng | `pnpm --filter @vinacon/shared typecheck && check` | Mỗi lần sửa `packages/shared` | Không lỗi |
| CSDL | `db/test.sql` + `db/test_002.sql` trong một phiên psql | Mỗi migration | 76/76 ĐẠT (tăng khi thêm tình huống) |
| API | Vitest gọi HTTP vào máy chủ thật, CSDL Docker dựng lại từ `001 + 002 + seed` trước mỗi tệp kiểm | Mỗi commit | Mọi TC-01–TC-53 có ca tự động và đạt |
| Giao diện | Trình diễn theo kịch bản (mục 4) trên Web và máy Android thật | Cuối mỗi mốc có màn hình | Theo bảng 8.3 của đặc tả giao diện |

## 2. Kiểm thử API

- Mỗi FR một tệp `apps/api/src/test/tc-<nn>.test.ts`, tên ca bắt đầu bằng mã TC và trích tiêu chí đạt của SRS mục 4, ví dụ `it('TC-25: Bắt đầu bị từ chối khi còn mục bắt buộc chưa đạt, liệt kê đủ điều kiện', …)`.
- Trợ giúp chung `test/helpers.ts`: `login(phone)` (mật khẩu `Vinacon2026` của seed), `cmd(session, code, input)`, `q(session, code, params)`, `expectError(promise, code, rule?)`, `resetDb()`.
- Tài khoản seed dùng trong kiểm thử: `0900000001` Quản trị viên; `0900000002` Quản lý dự án; `0900000003` Điều phối viên K1, K2; `0900000004` Điều phối viên khu khác; `0900000005`, `0900000006` QC; `0900000011` Tổ trưởng Tổ cốt thép 1; `0900000013` Tổ trưởng Tổ bê tông 1 (xem `db/seed.sql` cho đủ danh sách).
- Ca bắt buộc ngoài TC: `authz.test.ts` (docs/03 mục 7), `transitions.test.ts` (docs/05 mục 1), `notify.test.ts`, `jobs.test.ts` (docs/06 mục 5), `offline.test.ts` (docs/07 mục 6).
- Không giả lập CSDL. Không bỏ qua ca kiểm khi đỏ; sửa mã cho đúng tài liệu.

## 3. NFR

| NFR | TC | Cách kiểm |
|---|---|---|
| NFR-01 | TC-54 | Sinh dữ liệu AS-11 (`scripts/gen-load-data.ts`: 5 dự án × 2.000 Công việc), đo p95 ≤ 2 s và truy vấn báo cáo ≤ 5 s; script dùng `fetch` có sẵn trong Node.js, không thêm thư viện tải ngoài |
| NFR-02 | TC-55 | `jobs.test.ts` với ngưỡng 1 giờ |
| NFR-03 | TC-56 | So `notification.created_at` và `pushed_at` |
| NFR-04 | TC-57 | Ảnh 12 MP qua MH-M15 → ≤ 1 MB, phóng to đọc được |
| NFR-06 | TC-59 | Đếm chạm trên máy thật cho bốn thao tác Tổ trưởng |
| NFR-07, NFR-08 | TC-60, TC-61 | Rà màn hình; đo cỡ chữ, vùng chạm, tương phản |
| NFR-10 | TC-63 | Chế độ máy bay 7 ngày (rút ngắn bằng đổi giờ máy), khởi động lại máy |
| NFR-11 | TC-64 | Chạy `scripts/backup.sh`, khôi phục vào CSDL trống, so số dòng |
| NFR-12–NFR-16 | TC-65–TC-69 | Ca API: mật khẩu yếu, 5 lần sai, phiên Web 8 giờ (đổi `expires_at`), gọi thẳng API không quyền, sửa lần kiểm bị chặn |
| NFR-17, NFR-18 | TC-70, TC-71 | Trình diễn; chạy bộ kiểm thử giao diện trên Android 10, iOS 15, Chrome, Edge, Firefox |

### Dữ liệu TC-54

Chạy lệnh sau khi API dùng CSDL riêng tên `vinacon_perf` trên máy cục bộ, cổng 3001; CSDL phải vừa nạp seed và chỉ có dự án NXA:

```bash
PERF_DATASET_ALLOW_WRITE=YES DATABASE_URL=postgres://vinacon_api:dev@127.0.0.1:55432/vinacon_perf pnpm perf:load
```

Script tạo thêm bốn dự án, đủ 2.000 Công việc mỗi dự án; mỗi dự án dùng ba khu vực để không vượt giới hạn mã ba chữ số của một khu vực. Dùng `PERF_DATASET_ALLOW_WRITE=YES DATABASE_URL=postgres://vinacon_api:dev@127.0.0.1:55432/vinacon_perf pnpm perf:load -- --benchmark-only` để đo lại trên bộ dữ liệu đã tạo.

## 4. Kịch bản vòng đời (SRS mục 4)

Một Công việc lấy từ danh mục mẫu chạy lần lượt dòng 1, 2, 3, 5, 6, 9, 10, 8, 11, 13 của bảng 3.6.1, có một lần kiểm lại, một vướng mắc đi đủ bốn trạng thái, một lần đổi hạn; Tạm dừng, Tiếp tục và Hủy bằng Công việc riêng. Dữ liệu và màn hình theo mục 7, 9.3 của đặc tả giao diện:

| Bước | Ai | Màn hình | Lệnh | Kết quả |
|---|---|---|---|---|
| 1 | Phạm Minh Đức (ĐPV) | MH-W14 | `TASK_CREATE` K1 Cốt thép móng | Mã K1-001, Chưa phân tổ |
| 2 | ĐPV | MH-W15 | `TASK_ASSIGN` Tổ cốt thép 1 | Chờ Tổ trưởng tổ chức thực hiện; Vũ Văn Hùng nhận thông báo đẩy |
| 3 | Vũ Văn Hùng (TT) | MH-M01 | `TASK_ACCEPT` | Đã tiếp nhận |
| 4 | ĐPV | MH-W16 | `TASK_CHANGE_PLAN` hạn 16/10 → 17/10, lý do | Lịch sử có giá trị cũ, mới, lý do |
| 5 | TT | MH-M03 | `CHECKLIST_SAVE` mọi mục Đạt | — |
| 6 | TT | MH-M01 | `TASK_START` | Đang thực hiện |
| 7 | TT | MH-M05 | `PROGRESS_UPDATE` 50%, 2 tấn, nhật ký | Cộng dồn 2,0 / 4,2 tấn; kiểm tra xác nhận khi nhập vượt dự kiến |
| 8 | TT | MH-M11 | `ISSUE_CREATE` Thiếu 20 con kê đệm, có chặn | Mới, người xử lý ĐPV |
| 9 | TT | MH-M01 | `TASK_REPORT_DONE` | Thi công xong; QC nhận thông báo |
| 10 | Nguyễn Văn Bình (QC) | MH-M14, M15 | `INSPECTION_RECORD` Không đạt "Thiếu con kê góc A1 móng M3" + ảnh | Yêu cầu làm lại |
| 11 | ĐPV | MH-W19 | `ISSUE_ACCEPT`, `ISSUE_RESOLVE` | Đã xử lý |
| 12 | TT | MH-M10 | `ISSUE_CONFIRM_CLOSE` | Đã đóng |
| 13 | TT | MH-M07 | `TASK_REPORT_FIXED` | Thi công xong; yêu cầu Kiểm lại |
| 14 | Đỗ Thị Lan (QC) | MH-M14 | `INSPECTION_RECORD` Đạt | Đạt; TT nhận nhắc gửi báo cáo |
| 15 | TT | MH-M08 | `CREW_REPORT_SUBMIT` (tóm tắt điền sẵn) | Đã báo cáo cấp tổ |
| 16 | ĐPV | MH-W16 | `TASK_CONFIRM_COMPLETE` | Hoàn tất; Tổ trưởng K1-002 được báo việc tiền nhiệm đã đủ |
| 17 | — | MH-W25 | `TASK_TIMELINE` | Dòng thời gian đủ người, thời điểm, lý do từng bước (TC-48) |
| Riêng | ĐPV | MH-W16 | `TASK_SUSPEND` K2-001 "Mưa lớn", `TASK_RESUME` | Hạn hiệu lực lùi theo số ngày dừng |
| Riêng | Trần Văn Quang (QLDA) | MH-W16 | `TASK_CANCEL` T1-001 | Đã hủy, lịch sử còn |

Chuỗi `rule_no` của K1-001 trong `task_status_history` phải là `1, 2, 3, 5, 6, 9, 10, 8, 11, 13`.
