# Dữ liệu thử chức năng

`prepare-functional-test-data.ts` bổ sung 11 Công việc vào dự án chạy thử NXA đã có từ `db/seed.sql`, trên CSDL phát triển cục bộ `vinacon`. Mọi thao tác ghi đi qua hợp đồng HTTP, phân quyền, lệnh và `withAction`; không dựng lại CSDL, không tắt trigger. Chạy lại giữ nguyên Công việc cùng tên, không khôi phục những thao tác người dùng đã thử.

Chạy từ thư mục gốc bằng PowerShell:

```powershell
$env:DATABASE_URL='postgres://vinacon_api:dev@localhost:5433/vinacon'
node node_modules/tsx/dist/cli.mjs apps/api/scripts/prepare-functional-test-data.ts
```

Tài khoản của dữ liệu nền dùng mật khẩu `Vinacon2026`: Quản trị viên `0900000001`, Quản lý dự án `0900000002`, Điều phối viên `0900000003`, QC `0900000005`, Tổ trưởng `0900000011`. Tổ trưởng chỉ đăng nhập kênh Mobile; ghi kết quả QC cũng dùng Mobile.

| Mã khi nạp lần đầu | Kịch bản cần thử tiếp |
|---|---|
| K1-001 | Sửa Công việc, giao Tổ (TC-16) |
| K1-002 | Tiếp nhận (TC-18, TC-19) |
| K1-003 | Rà điều kiện, kiểm chặn Bắt đầu (TC-22, TC-25) |
| K1-004 | Ghi tiến độ, nhật ký, Thi công xong (TC-26–TC-28) |
| K1-005 | Nhận xử lý, giải quyết, xác nhận đóng vướng mắc (TC-29–TC-31) |
| K1-006 | Tiếp tục Công việc đang Tạm dừng (TC-35) |
| K1-007 | QC ghi kết quả tại hàng chờ kiểm (TC-38) |
| K1-008 | Gửi báo cáo cấp tổ khi Đạt (TC-41) |
| K1-009 | Xác nhận Hoàn tất hoặc Yêu cầu xem lại (TC-42) |
| K1-010 | Xem truy vết, báo cáo, mở lại (TC-43, TC-44–TC-50) |
| K1-011 | Kiểm tra lịch sử Đã hủy (TC-36) |

Mã Công việc do CSDL cấp nên có thể khác nếu đã có dữ liệu. Tìm theo tên bắt đầu bằng `TC-`. Dữ liệu kiểm chứng ghi kết quả Đạt không kèm ảnh; khi thử Không đạt, QC cần tự chụp ảnh và mô tả lỗi theo quy định.

## Dự án thứ hai để kiểm thử chuyển dự án và bộ lọc

`prepare-multiproject-test-data.ts` tạo dự án cục bộ `KTVP-B` – Nhà văn phòng Khu B – Kiểm thử, có 2 hạng mục, 3 khu vực (B1, B2, SB), 3 Loại công việc sao chép từ danh mục Hiệu lực của NXA và 3 Tổ tham gia. Thành viên dùng tài khoản nền: Quản lý dự án `0900000002`, Điều phối viên `0900000003`, QC `0900000005`.

```powershell
$env:DATABASE_URL='postgres://vinacon_api:dev@localhost:5433/vinacon'
$env:RUN_JOBS='false'
node node_modules/tsx/dist/cli.mjs apps/api/scripts/prepare-multiproject-test-data.ts
```

Nếu tài khoản đã đổi mật khẩu, cung cấp qua biến môi trường `TEST_PASSWORD_<số điện thoại>` trong phiên chạy, không ghi mật khẩu vào tệp hoặc commit. Cả hai script hỗ trợ biến này.

12 Công việc có mục đích kiểm chứng: chỉnh sửa và giao Tổ (TC-16); tiếp nhận (TC-18); chặn Bắt đầu và mốc kiểm trước thi công (TC-22, TC-25); tiến độ của Tổ cốt thép và Tổ nề (TC-26); vướng mắc vật tư (TC-29); Tạm dừng (TC-35); chờ QC (TC-38); báo cáo cấp tổ (TC-41); xác nhận Hoàn tất (TC-42); truy vết Hoàn tất (TC-48). Ngày lấy theo giờ Việt Nam lúc tạo, gồm hạn đã qua, sắp đến và còn xa để kiểm chứng cảnh báo/bộ lọc. Chạy lại giữ Công việc đã có và không khôi phục trạng thái đã thao tác; nếu lần chạy bị ngắt giữa một chuỗi lệnh, cần kiểm tra Công việc đó trước khi tiếp tục kiểm thử.
