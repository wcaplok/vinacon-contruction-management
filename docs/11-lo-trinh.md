# 11. Lộ trình lập trình

Làm tuần tự theo mốc; mốc sau chỉ bắt đầu khi mốc trước đạt mục "Xong khi". Mỗi mốc chia thành nhiệm vụ nhỏ cỡ một phiên làm việc với AI (một lệnh, một truy vấn hoặc một màn hình), mỗi nhiệm vụ kết thúc bằng chạy kiểm thử liên quan. Mã mốc dùng trong tên nhánh và commit (`M5 FR-25: …`).

| Mốc | Nội dung | Lệnh, truy vấn, màn hình | Xong khi |
|---|---|---|---|
| **M0 Khung** | Monorepo pnpm; Docker Compose PostgreSQL; `db/reset.sh`; `apps/api` chạy Hono với `/health`; sinh `db/types.ts`; `withAction`, `errors.ts`, `register.ts` (đăng ký từ danh mục, thiếu tệp xử lý thì báo lỗi rõ khi khởi động – tạm cho phép bằng biến `ALLOW_MISSING_HANDLERS=true` đến M10); `apps/app` Expo chạy được Web và Android với màn hình trống | — | `pnpm dev` chạy cả hai; `db/test.sql` + `test_002.sql` 76/76; `shared check` không lỗi |
| **M1 Đăng nhập, quyền** | `auth`, phiên, đổi mật khẩu, `authz` (context, 9 phạm vi, authorize), `ME`, `PROJECTS`; app: phiên, `_layout` hai nhánh, WebShell, MobileShell, TP-09, MH-C01, MH-C02 | `AUTH_*`, `ME`, `PROJECTS`; MH-C01, C02 | TC-01, TC-03, TC-65, TC-67; đăng nhập sai kênh bị từ chối đúng câu |
| **M2 Thành phần giao diện** | `theme.ts`, `format.ts`, TP-01–TP-11, `Button`, `TaskActions`, `ConfirmDialog`, `RefusalDialog`; trang trưng bày thành phần (chỉ ở bản dev) để so với trang Thành phần của Figma | — | Mỗi TP khớp Figma; GD-02 trên Android |
| **M3 Dữ liệu nền (QT01–QT03)** | Tài khoản, Tổ, thành viên Tổ, dự án, hạng mục, khu vực, thành viên dự án, Tổ tham gia, ngưỡng | Lệnh `ACCOUNT_*`, `CREW_*`, `PROJECT_*`, `SECTION_*`, `AREA_*`, `MEMBER_*`, `THRESHOLD_UPDATE`; MH-W01–W04, W06–W10, M12 | TC-02, TC-05–TC-12, TC-15 |
| **M4 Danh mục (QT04)** | Loại công việc, sao chép, phiên bản, soạn, gửi, ban hành, trả về | `WORK_TYPE_*`, `CATALOG_*`; MH-W11, W12 | TC-13, TC-14 |
| **M5 Lập, giao, tiếp nhận, bắt đầu (QT05, QT06, QT08)** | Lập, sửa, xóa, nhân bản, việc tiền nhiệm, giao, tiếp nhận, rà checklist, yêu cầu kiểm mốc, xin và duyệt ngoại lệ, Bắt đầu; `computeTaskActions`; `notify` (sự kiện của mốc này); MH-W13 dạng đơn giản | `TASK_CREATE…TASK_ASSIGN`, `TASK_ACCEPT`, `CHECKLIST_SAVE`, `INSPECTION_REQUEST_BEFORE/WITHDRAW`, `EXCEPTION_*`, `TASK_START`; `TASK`, `MY_CREW_TASKS`, `TASK_TRACKING`; MH-W13–W16, W18, M01–M04, M19 | TC-16–TC-19, TC-22–TC-25; `transitions.test.ts` |
| **M6 Thực hiện, kiểm tra (QT09, QT12, QT13)** | Tiến độ, nhật ký, Thi công xong, rút lại, Đã khắc phục; hàng chờ kiểm; ghi kết quả, ảnh; cảnh báo Không đạt lặp lại; **dùng hàng chờ gửi ngay từ đầu** (docs/07) nhưng chưa làm MH-M20 | `PROGRESS_UPDATE`, `DAILY_LOG_CREATE`, `TASK_REPORT_DONE`, `TASK_WITHDRAW_DONE`, `TASK_REPORT_FIXED`, `PHOTO_UPLOAD`, `INSPECTION_RECORD`; `INSPECTION_QUEUE`, `INSPECTION_REQUEST`, `INSPECTION`, `PHOTO`; MH-M05–M07, M13–M15, W20 | TC-26–TC-28, TC-37–TC-40, TC-57 |
| **M7 Vướng mắc (QT10)** | Ghi, nhận, chuyển cấp, giải quyết, đóng, chưa đồng ý, nguyên nhân ngoài Tổ; `issue-handler` đủ bảng 3.6.2 | `ISSUE_*`; `ISSUES`, `ISSUE`; MH-W19, M10, M11 | TC-29–TC-31 |
| **M8 Đổi Tổ, điều chỉnh, Hoàn tất (QT07, QT11, QT14)** | Yêu cầu xem xét, xét, thu hồi (đủ 8 bước), đổi lịch, tạm dừng, tiếp tục (áp dụng HELD), hủy, báo cáo cấp tổ (cả gửi thay), yêu cầu xem lại, xác nhận Hoàn tất, kiểm bổ sung, mở lại | `REVIEW_*`, `TASK_REVOKE`, `TASK_CHANGE_PLAN`, `TASK_SUSPEND`, `TASK_RESUME`, `TASK_CANCEL`, `CREW_REPORT_SUBMIT`, `TASK_REQUEST_REVISION`, `TASK_CONFIRM_COMPLETE`, `INSPECTION_REQUEST_SUPPLEMENTARY`, `TASK_REOPEN`; MH-W17, M08, M09, M18 | TC-20, TC-21, TC-34–TC-36, TC-41–TC-43; kịch bản vòng đời docs/10 mục 4 chạy trọn trên app |
| **M9 Tác vụ nền, thông báo, ngoại tuyến** | `recipients` đủ 19 nhóm; push-sender; 6 tác vụ nhắc; MH-C03 cả hai kênh; MH-M20; khóa tài khoản khi còn mục chờ gửi | `NOTIFICATIONS`, `NOTIFICATION_MARK_READ`, `NOTIFICATION_MARK_ALL_READ`, `AUTH_SET_PUSH_TOKEN`; MH-C03, M20 | TC-32, TC-33, TC-51, TC-53, TC-55, TC-56, TC-63; `notify.test.ts`, `jobs.test.ts`, `offline.test.ts` |
| **M10 Báo cáo, truy vết, xuất file (QT15)** | Tổng quan, ba báo cáo, truy vết, lịch sử thay đổi, Excel, PDF; MH-W13 đủ lọc; tắt `ALLOW_MISSING_HANDLERS` | `OVERVIEW`, `REPORT_*`, `TASK_TIMELINE`, `AUDIT_LOG`, `EXPORT_*`, `DAILY_LOGS`; MH-W05, W21–W25, M16, M17 | TC-44–TC-50, TC-52, TC-54; khởi động không còn thiếu tệp xử lý nào |
| **M11 Hoàn thiện, triển khai** | Rà 48 màn hình theo bảng 8.3; đo NFR; sao lưu; Docker Compose production; Caddy HTTPS; APK bằng EAS Build | — | TC-58–TC-64, TC-66, TC-68–TC-71; demo kịch bản trên Android thật |

## Cách giao một nhiệm vụ cho AI

Mẫu lời nhắc (dán nguyên, thay phần trong ngoặc):

```
Đọc AGENTS.md. Nhiệm vụ: mốc <M5>, cài đặt lệnh <TASK_START> (và/hoặc truy vấn <...>, màn hình <MH-M01>).
Nguồn: packages/shared (COMMANDS.<TASK_START>, ...), docs/02 mục <5.4>, docs/05, docs/08 mục 7, đặc tả giao diện màn hình <MH-M01>.
Viết kiểm thử <TC-25> trước, chạy cho đỏ, rồi cài đặt cho xanh. Không sửa packages/shared, db/, docs/.
Xong thì báo: tệp đã sửa, kiểm thử đã chạy và kết quả, chỗ tài liệu chưa rõ (nếu có).
```
