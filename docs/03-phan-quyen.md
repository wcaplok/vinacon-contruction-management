# 03. Phân quyền (FR-04, NFR-14, NFR-15, GD-08, GD-13)

## 1. Vai trò hiệu lực

Vai trò không lưu trong phiên; mỗi yêu cầu nạp lại từ CSDL (`authz/context.ts`), nên khóa tài khoản, kết thúc vai trò, rút Tổ có hiệu lực ngay (NFR-14).

| Vai trò | Có khi | Bảng |
|---|---|---|
| `ADMIN` | `account.is_admin = true` | `account` |
| `PROJECT_MANAGER`, `COORDINATOR`, `QC` | Dòng `project_member` của dự án có `valid_to IS NULL` | `project_member` |
| Khu vực phụ trách của `COORDINATOR` | Dòng `area_assignment` có `valid_to IS NULL` của vai trò đó | `area_assignment` |
| `CREW_LEADER` trong một dự án | Dòng `crew_member` `role = 'LEADER'`, `valid_to IS NULL` của một Tổ đang `ACTIVE` và có `project_crew` với `left_on IS NULL` trong dự án | `crew_member`, `crew`, `project_crew` |

Không có vai trò Công nhân (RL-04). Một người có thể giữ nhiều vai trò cùng lúc (RL-05).

```ts
// apps/api/src/authz/context.ts
export interface RequestCtx {
  accountId: number; fullName: string; isAdmin: boolean;
  channel: 'WEB' | 'MOBILE'; sessionId: string;
  /** projectId → vai trò; khu vực phụ trách; Tổ đang làm Tổ trưởng */
  projects: Map<number, { roles: Set<Role>; memberIds: Map<ProjectRole, number>; areaIds: Set<number>; crewIds: Set<number> }>;
  /** Gán ở bước authorize: vai trò dùng cho thao tác, ghi vào app.actor_role */
  actingRole?: Role;
}
```

## 2. Thuật toán `authorize(ctx, def, input)`

```
nếu def.actors = 'PUBLIC'  → cho qua
nếu chưa đăng nhập          → UNAUTHENTICATED
nếu mustChangePassword và lệnh không thuộc {AUTH_CHANGE_PASSWORD, AUTH_LOGOUT, ME} → PASSWORD_CHANGE_REQUIRED
nếu def.actors = 'ANY'     → cho qua (lệnh tự giới hạn vào dữ liệu của chính người dùng)
với từng actor trong def.actors theo thứ tự:
    nếu ctx.channel ∉ actor.channels → bỏ qua
    nếu scopeCheck[actor.scope](ctx, actor.role, input) = true → ctx.actingRole = actor.role; cho qua
→ FORBIDDEN (câu MESSAGES.FORBIDDEN)
```

Lỗi `FORBIDDEN` và `NOT_FOUND` không cho biết đối tượng có tồn tại hay không: đối tượng ngoài phạm vi xem trả `NOT_FOUND` (FR-04 (3)).

## 3. Chín phạm vi (`authz/scopes.ts`)

Mỗi phạm vi nhận `(ctx, role, input)`, tự tìm dự án, khu vực, Tổ của đối tượng từ khóa trong `input` theo bảng "Khóa → đối tượng" dưới, rồi trả đúng/sai.

| Phạm vi | Đúng khi |
|---|---|
| `SELF` | Đối tượng thuộc chính `ctx.accountId` |
| `COMPANY` | `ctx.isAdmin` |
| `PROJECT` | `role ∈ ctx.projects.get(projectId).roles` |
| `AREA` | `role = 'COORDINATOR'`, có vai trò trong dự án và khu vực của đối tượng ∈ `areaIds` (CT-05). Lệnh có khu vực đích (`TASK_CREATE`, `TASK_CLONE`) xét mọi khu vực đích |
| `CREW_OF_TASK` | `role = 'CREW_LEADER'` và Tổ của phân công hiệu lực của Công việc ∈ `crewIds` của dự án (Tổ còn trong dự án, đang Hoạt động). Công việc được mở lại vẫn ghi Tổ cũ: Tổ đã rút thì không ai có phạm vi này (FR-41 (5)) |
| `OWN_CREW` | `role = 'CREW_LEADER'` và Tổ của đối tượng là Tổ mình đang làm Tổ trưởng (Tổ `ACTIVE`) |
| `ISSUE_HANDLER` | `issue.handler_id = ctx.accountId` và `role` đúng với cấp: `CREW` → `CREW_LEADER`, hoặc `COORDINATOR`, `PROJECT_MANAGER` khi đứng thay Tổ trưởng; `COORDINATION` → `COORDINATOR`, hoặc `PROJECT_MANAGER` khi đứng thay; `PROJECT` → `PROJECT_MANAGER` |
| `ISSUE_REPORTER` | `ctx.accountId ∈ reporterRightsHolders(issue)` (docs/02 mục 5.6) và `role` là vai trò khiến người đó có quyền |
| `REQUESTER` | Yêu cầu xem xét gắn với phân công ban đầu (`review_request.assignment_id`); người xem hiện là Tổ trưởng của Tổ đã gửi và Tổ vẫn thuộc dự án (`Tổ ∈ crewIds`), kể cả khi phân công đã bị thu hồi |

Khóa → đối tượng (dùng chung cho mọi phạm vi):

| Khóa trong input | Đối tượng | Lấy dự án, khu vực, Tổ |
|---|---|---|
| `projectId` | dự án | — |
| `taskId`, `taskIds` | Công việc | `task.project_id`, `task.area_id`, phân công hiệu lực |
| `areaId`, `areaIds` | khu vực | `area.project_id` |
| `sectionId` | hạng mục | `project_section.project_id` |
| `memberId` | thành viên dự án | `project_member.project_id` |
| `crewMemberId` | thành viên Tổ | `crew_member.crew_id` |
| `crewId` | Tổ | — |
| `projectCrewId` | Tổ tham gia | `project_crew.project_id` |
| `workTypeId` | Loại công việc | `work_type.project_id` |
| `versionId` | phiên bản danh mục | qua `work_type` |
| `reviewRequestId` | yêu cầu xem xét | qua `task` |
| `exceptionId` | ngoại lệ | qua `task` |
| `requestId` | yêu cầu kiểm | qua `task` |
| `inspectionId` | lần kiểm | qua `task` |
| `issueId` | vướng mắc | qua `task` |

## 4. Kênh và đăng nhập sai kênh

Hai kênh dùng chung quyền, chỉ khác chức năng đưa ra (SRS 1.3.3). Điểm cuối kiểm `X-Channel` = kênh của phiên; mỗi actor của lệnh, truy vấn khai `channels`.

| Tài khoản | Web | Mobile |
|---|---|---|
| Chỉ là Quản trị viên | Được | Từ chối ngay ở đăng nhập: "Tài khoản Quản trị viên dùng trên ứng dụng Web." |
| Chỉ là Tổ trưởng (không vai trò dự án, không Quản trị viên) | Từ chối: "Tài khoản Tổ trưởng dùng trên ứng dụng điện thoại." | Được |
| Có vai trò dự án (Quản lý dự án, Điều phối viên, QC) | Được | Được |
| Chưa có vai trò nào | Được, màn hình trống "Bạn chưa được phân công vào dự án nào." | Như Web |

## 5. Menu và màn hình đầu (GD-13)

- Menu = hợp các mục của mọi vai trò hiệu lực trong dự án đang chọn trên kênh hiện tại (`WEB_MENU`, `MOBILE_TABS` trong `screens.ts`), bỏ mục trùng, giữ thứ tự xuất hiện đầu tiên theo `ROLE_PRIORITY`.
- Màn hình đầu: mục đầu của vai trò đứng trước trong `ROLE_PRIORITY` (Quản lý dự án, Điều phối viên, QC, Tổ trưởng). Quản trị viên trên Web: MH-W01.
- Bộ chọn dự án (TP-09) chỉ liệt kê dự án có vai trò (Tổ trưởng: dự án Tổ đang tham gia); dự án Đã kết thúc ghi "chỉ xem", mọi lệnh trên dự án đó bị từ chối ở CSDL hoặc ở `authorize` (trừ Mở lại dự án).

## 6. Quy tắc riêng

| Quy tắc | Cách làm |
|---|---|
| RL-05 không tự kiểm, không tự xác nhận | CSDL chặn (`fn_inspection_before`, `complete_blockers`). Giao diện hiện nút khóa kèm lý do qua điều kiện `NOT_OWN_CREW` (GD-08) |
| Liên hệ cá nhân (NFR-15, GD-08) | Số điện thoại, email chỉ trả khi người xem là Quản trị viên hoặc cùng dự án đang hiệu lực với người đó; các truy vấn khác chỉ trả họ tên |
| Dữ liệu của người đã khóa, Tổ đã rút (RL-19) | Vẫn hiển thị đủ trong truy vết, lịch sử, báo cáo |
| Điều phối viên xem toàn dự án | Truy vấn dùng phạm vi `PROJECT`; mặc định lọc khu vực phụ trách (`myAreasOnly`), bỏ lọc để xem toàn dự án (GD-09) |
| Quản trị viên không thao tác Công việc | Không lệnh Công việc nào có actor `ADMIN` |

## 7. Kiểm thử bắt buộc (TC-04, TC-67)

Với mỗi lệnh trong `COMMANDS`, bộ kiểm `authz.test.ts` sinh tự động một ca gọi bằng tài khoản không có vai trò nào trong `actors` và một ca gọi sai kênh; cả hai phải nhận 403. Ngoài ra có các ca tay của TC-04: Tổ trưởng xem Công việc Tổ khác (404), người ngoài dự án (404), Điều phối viên giao ngoài khu vực (403), người vừa là Tổ trưởng vừa là QC ghi kết quả cho Tổ mình (`RULE` RL-05).
