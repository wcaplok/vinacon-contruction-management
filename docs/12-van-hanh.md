# 12. Cài đặt, chạy, triển khai

## 1. Yêu cầu máy

Node 22 LTS, pnpm 9+ (`corepack enable`), Docker Desktop (PostgreSQL), Android Studio hoặc điện thoại Android có Expo Go cho bản dev; tài khoản Expo (EAS) để dựng APK.

## 2. Thư viện (major cố định)

| Gói | Dùng ở | Major |
|---|---|---|
| `zod` | shared, api, app | 3.25.76 (khóa đúng bản) |
| `hono`, `@hono/node-server` | api | 4.x, 1.x |
| `kysely`, `pg`, `kysely-codegen` | api | 0.28.x, 8.x, 0.x |
| `bcryptjs` | api | 3.x |
| `node-cron` | api | 3.x |
| `expo-server-sdk` | api | 3.x |
| `exceljs` | api | 4.x |
| `pdfkit` | api | 0.x mới nhất |
| `sharp` | api | 0.35.x (giải mã WebP sang PNG khi nhúng ảnh vào phiếu PDF; kèm libvips, không cần gói hệ thống) |
| `pino` | api (log) | 9.x |
| `vitest`, `tsx`, `typescript` | mọi gói | 3.x, 4.x, 5.x |
| Expo SDK và thư viện `expo-*` | app | bản ổn định mới nhất lúc khởi tạo, cài bằng `npx expo install` |
| `@tanstack/react-query`, `react-hook-form`, `@hookform/resolvers` | app | 5.x, 7.x, 3.x |

Không thêm thư viện ngoài bảng (thêm thì sửa `docs/00` trước).

## 3. Tệp gốc của monorepo

```yaml
# pnpm-workspace.yaml
packages: ['apps/*', 'packages/*']
```

```ini
# .npmrc  (Expo cần node_modules phẳng)
node-linker=hoisted
```

```json
// package.json (gốc)
{ "private": true, "packageManager": "pnpm@9",
  "scripts": {
    "db:reset": "bash db/reset.sh",
    "db:test": "bash db/test.sh",
    "db:types": "kysely-codegen --dialect postgres --default-schema vinacon --out-file apps/api/src/db/types.ts",
    "check": "pnpm -r typecheck && pnpm --filter @vinacon/shared check",
    "dev:api": "pnpm --filter @vinacon/api dev",
    "dev:app": "pnpm --filter @vinacon/app start",
    "test": "pnpm --filter @vinacon/api test" } }
```

```yaml
# docker-compose.yml (dev)
services:
  db:
    image: postgres:16
    environment: { POSTGRES_DB: vinacon, POSTGRES_USER: vinacon_owner, POSTGRES_PASSWORD: dev }
    ports: ['5432:5432']
    volumes: ['dbdata:/var/lib/postgresql/data', './db:/db:ro']
volumes: { dbdata: {} }
```

`db/reset.sh`: xóa và tạo lại CSDL, chạy `001_schema.sql`, `002_truoc_lap_trinh.sql`, `seed.sql`, `comments.sql` bằng `psql -v ON_ERROR_STOP=1`, rồi tạo vai trò đăng nhập `vinacon_api` (docs/02 mục 7). `db/test.sh`: `cat db/test.sql db/test_002.sql | psql …` (một phiên) và báo số ĐẠT, KHÔNG ĐẠT.

## 4. Biến môi trường (`.env.example`)

| Biến | Ví dụ | Ghi chú |
|---|---|---|
| `DATABASE_URL` | `postgres://vinacon_api:dev@localhost:5432/vinacon` | Vai trò `vinacon_api` |
| `PORT` | `3000` | |
| `WEB_ORIGIN` | `http://localhost:8081` | CORS; phải trùng origin của Web preview, ví dụ đổi sang `http://localhost:8093` khi chạy cổng 8093 |
| `STORAGE_DIR` | `./storage` | Thư mục ảnh kiểm lưu trên đĩa |
| `CLOUDINARY_URL` | `cloudinary://API_KEY:API_SECRET@CLOUD_NAME` | Tùy chọn, chỉ đặt ở backend. Khi có giá trị, ảnh kiểm tải mới được lưu trên Cloudinary |
| `RUN_JOBS` | `true` | Đúng một bản chạy bật |
| `EXPO_ACCESS_TOKEN` | — | Gửi thông báo đẩy (không bắt buộc ở dev) |
| `TZ` | `Asia/Ho_Chi_Minh` | Giờ tiến trình; CSDL vẫn tự tính giờ VN |
| `ALLOW_MISSING_HANDLERS` | `true` đến M10 | Cho khởi động khi còn lệnh chưa cài |
| `EXPO_PUBLIC_API_URL` | `http://192.168.1.10:3000/api/v1` | Tùy chọn ở `apps/app`; Expo Go tự lấy host của máy chạy Expo khi dev. Bản phát hành cần đặt URL HTTPS của API |

## 5. Chạy dev

Nếu máy đã cài PostgreSQL và đang dùng cổng 5432, chạy Docker ở cổng 5433. Trong PowerShell: `$env:POSTGRES_PORT='5433'` rồi `docker compose up -d db`. Trước khi chạy API trong cùng terminal, đặt `$env:DATABASE_URL='postgres://vinacon_api:dev@localhost:5433/vinacon'`. Dữ liệu trong volume Docker được giữ nguyên. Các lệnh dùng kết nối từ máy Windows cũng cần dùng cổng 5433; kết nối bên trong container vẫn dùng cổng 5432.

Lệnh `pnpm dev:api` tự đọc tệp `.env` ở gốc dự án bằng Node. Có thể lưu `POSTGRES_PORT=5433` và `DATABASE_URL=postgres://vinacon_api:dev@localhost:5433/vinacon` trong tệp này để Docker Compose và API dùng cùng CSDL qua các lần mở terminal. Nếu terminal đã đặt `DATABASE_URL`, biến đó được ưu tiên; xóa hoặc sửa giá trị cũ trước khi khởi động lại API. Tệp `.env` chỉ lưu cục bộ, không đưa vào Git.

```bash
pnpm i
docker compose up -d db
pnpm db:reset && pnpm db:test          # 76/76 ĐẠT
pnpm db:types
pnpm dev:api                            # http://localhost:3000/api/v1/health
pnpm dev:app                            # w: Web; a: Android
```

`db/reset.sh`, `db/test.sh` cần lệnh `psql` trên máy. Không cài psql thì chạy trong container: `docker compose exec -e OWNER_URL=postgres://vinacon_owner:dev@localhost:5432/vinacon db bash -c 'cd /db && bash reset.sh'` (thư mục `db/` đã gắn vào `/db` của container).

Đăng nhập thử: `0900000003` / `Vinacon2026` (Điều phối viên), `0900000011` / `Vinacon2026` (Tổ trưởng, trên điện thoại).

## 6. Triển khai (một máy chủ, SRS 3.5)

- Docker Compose production: `db` (PostgreSQL 16, volume), `api` (Node 22, `pnpm --filter @vinacon/api start` sau khi build), `caddy` (HTTPS tự cấp chứng chỉ – NFR-13; phục vụ thư mục `web-dist` là bản Web xuất bằng `npx expo export --platform web`, chuyển `/api/*` sang `api:3000`).
- Ảnh: volume `storage` gắn vào `api`.
- Android: `eas build -p android --profile preview` ra APK cài nội bộ (DP-03); iOS dựng khi có tài khoản Apple Developer.

### Môi trường production hiện hành (12/11/2026)

- Web (Vercel): https://vinacon-web.vercel.app
- API (Render): https://vinacon-api.onrender.com; kiểm tra sức khỏe tại `/health`. `WEB_ORIGIN` được đặt theo origin của Web. Gói Render Free có thể cold-start sau thời gian nhàn rỗi.
- Khi cấu hình service trực tiếp trong Render Dashboard, đặt Start Command là `pnpm --filter @vinacon/api start` như trong `render.yaml`. Lệnh này dùng `tsx` để Node phân giải các import của bản build.
- Ảnh kiểm trên Render: hệ tệp của service API là tạm thời, mỗi lần deploy lại hoặc khởi động lại sẽ xóa ảnh trong `STORAGE_DIR`, còn bản ghi `inspection_photo` trong CSDL vẫn giữ nên ảnh hiện "Không tải được ảnh kiểm tra". Cách chặn: `render.yaml` ở gốc kho mã khai báo Disk `vinacon-storage` gắn tại `/var/data` và đặt `STORAGE_DIR=/var/data/storage`; Disk là tính năng trả phí, gói Free không có. Chỉ ảnh chụp sau khi gắn Disk mới được giữ; ảnh đã mất chỉ khôi phục được từ `backup/` (mục 7).
- Kiểm chứng sau khi deploy: log khởi động của service API phải có dòng `[storage] Thư mục ảnh kiểm: /var/data/storage`. Nếu thấy `[storage] STORAGE_DIR="..." là đường dẫn tương đối` thì Disk chưa gắn và ảnh vẫn sẽ mất sau lần deploy kế tiếp. Nếu thấy `[storage] Không ghi được thư mục ảnh kiểm` thì ổ đã gắn nhưng service không có quyền ghi.
- `ensureStorage()` trong `apps/api/src/config.ts` chạy trước khi mở cổng: tạo thư mục, ghi thử rồi đọc lại, in đường dẫn tuyệt đối và cảnh báo khi `STORAGE_DIR` là đường dẫn tương đối. Cấu hình sai hiện ra lúc khởi động thay vì đợi tới lúc QC mở ảnh.
- CSDL (Render PostgreSQL 16): dịch vụ `vinacon-db`, database `vinacon_db`; ứng dụng kết nối bằng `DATABASE_URL` lưu trong biến môi trường của service API. Không đưa connection string hoặc credential vào GitHub.
- Android: EAS project `@eszxcvfds-team/vinacon`, package `vn.vinacon.app`, version `1.0.0`; APK cài nội bộ được đính kèm ở [GitHub Release v1.0.0](https://github.com/eszxcvfd/vinacon-construction-qc/releases/tag/v1.0.0).

### Lưu ảnh kiểm trên Cloudinary

1. Trong [Cloudinary Console](https://console.cloudinary.com/), chọn đúng Product Environment, mở **Settings → API Keys** và sao chép **API Environment Variable**. Chỉ dùng môi trường Cloudinary riêng dành cho kiểm thử khi chạy thử ngoài production.
2. Mở service backend trên Render, vào **Environment** và thêm biến `CLOUDINARY_URL`. Nếu Cloudinary sao chép cả dòng `CLOUDINARY_URL=cloudinary://…`, chỉ dán phần giá trị bắt đầu bằng `cloudinary://`. Để chạy cục bộ, đặt dòng đầy đủ trong `.env` ở gốc kho mã. Khóa chỉ lưu phía máy chủ, tránh đưa vào Git hoặc biến `EXPO_PUBLIC_*`.
3. Triển khai commit hỗ trợ Cloudinary rồi kiểm tra log `[storage] Ảnh kiểm mới được lưu trên Cloudinary`. Log này xác nhận đã chọn Cloudinary. Nếu service tạo thủ công và chạy bản dựng `dist`, dùng lệnh khởi động `node --import tsx apps/api/dist/index.js` và cài gói bằng `pnpm install --frozen-lockfile --prod=false` trước khi build. Trên môi trường kiểm thử, QC ghi một kết quả có ảnh, khởi động lại backend và xác nhận vẫn mở được ảnh và xuất được phiếu PDF có ảnh. Trong Media Library, ảnh phải có Delivery Type là `authenticated`.

Ảnh mới dùng khóa `inspections/cloudinary/<clientUuid>.<đuôi>`. API đọc ảnh trên Cloudinary sau khi kiểm quyền. Ảnh cũ vẫn được đọc từ `STORAGE_DIR` khi tệp gốc còn ở đó. Nếu lần kiểm cũ chỉ còn bản ghi trong CSDL, khôi phục tệp từ bản sao lưu về đường dẫn cũ. Giữ `CLOUDINARY_URL` trên backend để tiếp tục đọc các ảnh đã lưu ở Cloudinary.

## 7. Sao lưu (NFR-11)

`scripts/backup.sh` chạy hằng ngày bằng cron của máy chủ: `pg_dump -Fc` CSDL và `tar` thư mục ảnh vào `backup/<yyyymmdd>/`; giữ 30 bản gần nhất. Khôi phục: `pg_restore` vào CSDL trống, giải nén ảnh vào `STORAGE_DIR`. Thử khôi phục mỗi mốc M11 (TC-64).

Khi dùng Cloudinary, sao lưu riêng ảnh trên dịch vụ này cùng thông tin gắn với ảnh. `scripts/backup.sh` chỉ sao lưu tệp trên đĩa máy chủ.

## 8. Nhật ký máy chủ

`pino` ghi JSON: mỗi yêu cầu một dòng (phương thức, đường dẫn, mã lệnh, người dùng, thời gian, mã lỗi). Không ghi mật khẩu, mã phiên, nội dung ảnh.
