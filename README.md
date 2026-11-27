# VINACON — Quản lý công việc thi công và kiểm soát chất lượng

VINACON hỗ trợ các đội thi công và ban chỉ huy công trường quản lý vòng đời Công việc, cập nhật tiến độ tại hiện trường và kiểm soát chất lượng nội bộ trên Web và thiết bị di động.

Thông tin Công việc, Tổ phụ trách, lịch sử thi công, kết quả kiểm tra và vướng mắc được liên kết trong cùng hệ thống. Nhờ đó, người phụ trách có thể theo dõi tiến độ, trách nhiệm và căn cứ của các quyết định trong quá trình thi công.

**Phạm vi:** quản lý Công việc thi công và tự kiểm chất lượng nội bộ của VINACON. Hệ thống không xử lý nghiệm thu với tư vấn giám sát hoặc chủ đầu tư, kho vật tư, mua sắm, tài chính hay chấm công.

## Tính năng chính

- **Quản lý dự án và phân quyền:** thiết lập Hạng mục, Khu vực, Loại công việc, Tổ tham gia và thành viên dự án theo vai trò.
- **Quản lý Công việc:** lập kế hoạch, khai báo Công việc tiền nhiệm, giao Tổ, theo dõi tiếp nhận, lịch, tiến độ và nhật ký hiện trường.
- **Kiểm soát chất lượng:** rà điều kiện trước thi công; thực hiện kiểm tra theo checklist; ghi kết quả, mô tả và ảnh; theo dõi khắc phục, kiểm lại và xác nhận Hoàn tất.
- **Xử lý vướng mắc và ngoại lệ:** ghi nội dung, cấp xử lý, người phụ trách, lịch sử cập nhật và quyết định liên quan đến điều kiện thi công.
- **Báo cáo và truy vết:** xem tổng quan, báo cáo tiến độ, chất lượng, vướng mắc và lịch sử Công việc; xuất báo cáo, phiếu PDF và tệp Excel.
- **Hỗ trợ hiện trường:** ứng dụng di động có hàng chờ cho một số thao tác khi mất kết nối; hệ thống gửi thông báo đến người liên quan.

## Công nghệ

| Thành phần | Công nghệ |
|---|---|
| Ngôn ngữ | TypeScript |
| Web và ứng dụng di động | Expo, React Native, Expo Router |
| API | Hono, Zod, Kysely; Cloudflare Workers (tương thích Node.js) trên production, Node.js 22 khi phát triển cục bộ |
| Cơ sở dữ liệu | PostgreSQL 16 |
| Mã dùng chung | Monorepo pnpm, gói `packages/shared` |
| Kiểm thử | Vitest; Docker Compose cho PostgreSQL phát triển |
| Triển khai hiện tại | Web trên Vercel; API trên Cloudflare Workers; PostgreSQL 16 trên Render qua Hyperdrive |
| Dịch vụ tùy chọn | Cloudinary lưu ảnh kiểm; Expo Push gửi thông báo đẩy |

## Cấu trúc repository

    apps/
      api/             Máy chủ Hono, lệnh, truy vấn, dịch vụ và kiểm thử API
      app/             Ứng dụng Expo cho Web, Android và iOS
    packages/
      shared/          Hợp đồng, kiểu dữ liệu và nhãn dùng chung giữa app và API
    db/                Migration, dữ liệu khởi tạo và kịch bản kiểm thử PostgreSQL
    docs/              Tài liệu kiến trúc, nghiệp vụ, giao diện, vận hành và kiểm thử
    Design/            Ảnh giao diện và báo cáo đồ án
    scripts/           Lệnh hỗ trợ phát triển, kiểm tra và vận hành
    docker-compose.yml PostgreSQL dùng cho môi trường phát triển
    .env.example       Mẫu cấu hình môi trường cục bộ

## Yêu cầu môi trường

- Node.js 22 trở lên
- pnpm 9 trở lên (có thể bật qua Corepack)
- Docker Engine/Desktop có Docker Compose, dùng chạy PostgreSQL 16
- Git
- Để chạy trên điện thoại: Expo Go; Android Studio là tùy chọn nếu cần giả lập Android

## Cài đặt và chạy cục bộ

### 1. Lấy mã nguồn và cài dependencies

    git clone https://github.com/eszxcvfd/vinacon-construction-qc.git
    cd vinacon-construction-qc
    corepack enable
    pnpm install
    cp .env.example .env

Trong PowerShell, có thể thay lệnh sao chép cuối bằng Copy-Item .env.example .env.

### 2. Khởi tạo cơ sở dữ liệu phát triển

    docker compose up -d db
    pnpm db:reset

Mặc định, `pnpm db:reset` khởi tạo lại cơ sở dữ liệu `vinacon` trên PostgreSQL cục bộ. Lệnh này xóa dữ liệu trong cơ sở dữ liệu đích; chỉ dùng với CSDL phát triển, không trỏ cấu hình tới môi trường dùng chung hoặc production. Script tự dùng `psql` trên máy nếu có, nếu không sẽ gọi `psql` trong container Docker.

### 3. Chạy API và Web

Mở hai terminal tại thư mục gốc repository:

Terminal 1:

    pnpm dev:api

Terminal 2:

    pnpm dev:web

Mở Web tại [http://localhost:8081](http://localhost:8081). Có thể kiểm tra API tại [http://localhost:3000/health](http://localhost:3000/health).

### Chạy ứng dụng di động

    pnpm dev:mobile

Mở Expo Go trên điện thoại cùng mạng với máy tính và quét mã QR trong terminal/trình duyệt. Khi cần, đặt `EXPO_PUBLIC_API_URL` trong cấu hình cục bộ để ứng dụng dùng địa chỉ API có thể truy cập từ điện thoại.

### Kiểm tra mã nguồn

    pnpm check
    pnpm test

`pnpm check` kiểm tra kiểu và hợp đồng dùng chung. `pnpm test` chạy kiểm thử API và app; kiểm thử API cần cơ sở dữ liệu kiểm thử riêng được cấu hình theo [docs/10-kiem-thu.md](docs/10-kiem-thu.md). Không dùng dữ liệu production cho kiểm thử.

## Cấu hình môi trường

Các giá trị cục bộ an toàn có trong `.env.example`. Những biến thường cần cấu hình:

| Biến | Mục đích |
|---|---|
| `DATABASE_URL` | Kết nối API tới PostgreSQL |
| `OWNER_URL` | Kết nối quản trị dùng cho script khởi tạo CSDL cục bộ |
| `PORT`, `WEB_ORIGIN` | Cổng API và origin Web được phép gọi API |
| `STORAGE_DIR` | Thư mục lưu ảnh kiểm khi chạy cục bộ |
| `CLOUDINARY_URL` | Tùy chọn lưu ảnh trên Cloudinary; chỉ cấu hình phía máy chủ |
| `EXPO_ACCESS_TOKEN` | Tùy chọn gửi thông báo đẩy qua Expo |
| `EXPO_PUBLIC_API_URL` | Tùy chọn ghi đè địa chỉ API trong ứng dụng Expo |

Không đưa `.env`, mật khẩu, khóa API hoặc token lên Git. Cấu hình production được quản lý riêng trên dịch vụ triển khai.

## Hình ảnh giao diện

<table>
  <tr>
    <td align="center"><img src="docs/figures/web-4.2.1/tong-quan-du-an.png" width="420" alt="Màn hình tổng quan dự án"><br>Tổng quan dự án</td>
    <td align="center"><img src="docs/figures/web-4.2.1/danh-sach-cong-viec.png" width="420" alt="Danh sách Công việc"><br>Danh sách Công việc</td>
  </tr>
  <tr>
    <td align="center"><img src="docs/figures/web-4.2.1/bao-cao-chat-luong.png" width="420" alt="Báo cáo chất lượng"><br>Báo cáo chất lượng</td>
    <td align="center"><img src="docs/figures/web-4.2.1/chi-tiet-cong-viec.png" width="420" alt="Chi tiết Công việc"><br>Chi tiết Công việc</td>
  </tr>
</table>

## Nhóm thực hiện

Phân công dưới đây được tóm tắt từ báo cáo đồ án trong repository.

| Thành viên | Phần việc chính |
|---|---|
| Đỗ Đan Trường | Khảo sát, phân tích yêu cầu, thiết kế hệ thống và cơ sở dữ liệu, giao diện Web, kiểm thử và hoàn thiện báo cáo |
| Trần Trường Giang | Khảo sát, phân tích quy trình, thiết kế kiến trúc và cơ sở dữ liệu, giao diện Web, kiểm thử và hoàn thiện báo cáo |
| Nguyễn Minh Trung | Thiết kế và xây dựng các phân hệ tài khoản, Tổ, dự án, Công việc, tiến độ, chất lượng, thông báo, báo cáo và truy vết |
| Nguyễn Thành Lộc | Thiết kế giao diện Web/Mobile, kiểm thử, hoàn thiện báo cáo và chuẩn bị demo |

**Giảng viên hướng dẫn:** ThS. Trịnh Thị Xuân.

## Môi trường đang chạy

- Web: [vinacon-web.vercel.app](https://vinacon-web.vercel.app)
- API: [vinacon-api.eszxcvfd.workers.dev](https://vinacon-api.eszxcvfd.workers.dev); kiểm tra trạng thái tại [/health](https://vinacon-api.eszxcvfd.workers.dev/health)
- Cron Triggers trên Cloudflare gửi thông báo đẩy mỗi phút và chạy tác vụ nhắc/chuyển cấp mỗi 5 phút.
- PostgreSQL production vẫn ở Render; Cloudflare Hyperdrive kết nối Worker tới CSDL. Render chỉ lưu CSDL, API không chạy trên Render.
- Ảnh kiểm production lưu trên Cloudinary. Không commit connection string hoặc thông tin đăng nhập vào repository.

## Tài liệu thêm

- [Kiến trúc và quyết định công nghệ](docs/00-ke-hoach-va-quyet-dinh.md)
- [Kiến trúc hệ thống](docs/01-kien-truc.md)
- [Cài đặt, vận hành và triển khai](docs/12-van-hanh.md)
- [Kiểm thử và kịch bản](docs/10-kiem-thu.md)
