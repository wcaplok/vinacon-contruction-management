# VINACON – Hệ thống quản lý công việc thi công và kiểm soát chất lượng tại công trường

Bộ thiết kế hệ thống để lập trình (kể cả lập trình cùng AI). Một ứng dụng Expo chạy Web, Android, iOS; một máy chủ Node; một CSDL PostgreSQL.

## Bắt đầu

1. Đọc `AGENTS.md` (luật làm việc).
2. Đọc `docs/00-ke-hoach-va-quyet-dinh.md` và `docs/01-kien-truc.md`.
3. Cài đặt theo `docs/12-van-hanh.md` mục 5.
4. Làm theo mốc ở `docs/11-lo-trinh.md`, bắt đầu từ M0.

## Có sẵn

| Thư mục | Nội dung | Tình trạng |
|---|---|---|
| `db/` | CSDL: thiết kế gốc, 19 điểm sửa trước khi lập trình, dữ liệu mẫu, chú thích, 76 tình huống kiểm chứng | Đã chạy trên PostgreSQL 16: 76/76 ĐẠT |
| `packages/shared/` | Hợp đồng dùng chung: 11 trạng thái và 39 chuyển đổi, nhãn tiếng Việt, 92 lệnh, 44 truy vấn, 36 nút bảng 4.1, 42 sự kiện thông báo, 48 màn hình, menu | Đã biên dịch kiểm; `check` không lỗi |
| `docs/` | 14 tài liệu thiết kế | — |
| `apps/api`, `apps/app` | Chỗ dựng mã ở mốc M0 | Chưa có mã |

## Tài liệu

| Tệp | Nội dung |
|---|---|
| `docs/00-ke-hoach-va-quyet-dinh.md` | Công nghệ đã chốt và lý do |
| `docs/01-kien-truc.md` | Thành phần, lớp, thư mục, luồng một lệnh |
| `docs/02-co-so-du-lieu.md` | Migration, biến phiên, công thức ghi của từng lệnh |
| `docs/03-phan-quyen.md` | Vai trò, phạm vi, kênh, menu |
| `docs/04-api.md` | Quy ước HTTP, lỗi, danh mục 136 điểm cuối |
| `docs/05-trang-thai-va-nut.md` | Máy trạng thái, nút do máy chủ tính |
| `docs/06-thong-bao-va-tac-vu-nen.md` | Thông báo, đẩy, nhắc, chuyển cấp tự động |
| `docs/07-ngoai-tuyen.md` | Ghi khi mất kết nối và gửi lại |
| `docs/08-ung-dung.md` | Ứng dụng Expo: định tuyến, thành phần, màn hình |
| `docs/09-bao-cao-va-xuat-file.md` | Tổng quan, báo cáo, PPC, truy vết, Excel, PDF |
| `docs/10-kiem-thu.md` | Kiểm thử và kịch bản vòng đời |
| `docs/11-lo-trinh.md` | 12 mốc lập trình |
| `docs/12-van-hanh.md` | Cài đặt, chạy, triển khai, sao lưu |
| `docs/13-truy-vet.md` | FR → lệnh, truy vấn → màn hình → kiểm thử (sinh tự động) |

Tài liệu nghiệp vụ (Hồ sơ khảo sát, BRD, SRS, sơ đồ quy trình, Đặc tả giao diện, tệp Figma) do người phụ trách cung cấp kèm.
