-- =====================================================================
-- KIỂM CHỨNG MIGRATION 002 – chạy sau test.sql (dùng lại dữ liệu và hàm kiểm của test.sql)
-- =====================================================================
SET search_path TO vinacon;
SET ROLE vinacon_app;

-- M01, M03: tạo dự án tự có bộ ngưỡng; thiếu Quản lý dự án thì không tạo được
BEGIN;
SELECT set_app_context(acc('0900000001'), 'ADMIN', 'PROJECT_CREATE');
INSERT INTO project (code, name, created_by) VALUES ('DA2', 'Dự án thử 002', acc('0900000001'));
INSERT INTO project_member (project_id, account_id, role) SELECT id, acc('0900000002'), 'PROJECT_MANAGER' FROM project WHERE code = 'DA2';
COMMIT;
SELECT pg_temp.check_eq('M01. Tạo dự án tự tạo bộ ngưỡng mặc định (FR-15 (2))',
       (SELECT acceptance_wait_hours || '/' || due_soon_days || '/' || consecutive_fail_limit
          FROM project_threshold WHERE project_id = (SELECT id FROM project WHERE code = 'DA2')), '24/2/3');
SELECT pg_temp.expect_error('M03. Tạo dự án không chỉ định Quản lý dự án bị chặn (FR-09 (1))',
       $q$SELECT set_app_context(acc('0900000001'), 'ADMIN', 'PROJECT_CREATE');
          INSERT INTO project (code, name, created_by) VALUES ('DA3', 'Thiếu QLDA', acc('0900000001'))$q$, 'FR-09');

-- M02: kết thúc dự án từ Tạm dừng phải có lý do
BEGIN;
SELECT set_app_context(acc('0900000002'), 'PROJECT_MANAGER', 'PROJECT_SUSPEND', 'Chờ giấy phép');
INSERT INTO project_member (project_id, account_id, role) SELECT id, acc('0900000005'), 'QC' FROM project WHERE code = 'DA2';
UPDATE project SET status = 'ACTIVE' WHERE code = 'DA2';
UPDATE project SET status = 'SUSPENDED' WHERE code = 'DA2';
SELECT set_app_context(acc('0900000002'), 'PROJECT_MANAGER', 'PROJECT_CLOSE');
SELECT pg_temp.expect_error('M02. Kết thúc dự án từ Tạm dừng không có lý do bị chặn (FR-09)',
       $q$UPDATE project SET status = 'CLOSED' WHERE code = 'DA2'$q$, 'phải có lý do');
COMMIT;

-- M04: kích hoạt lại Tổ khi Tổ trưởng đã bị khóa tài khoản
RESET ROLE;
BEGIN;
SELECT set_app_context(acc('0900000001'), 'ADMIN', 'CREW_DEACTIVATE');
UPDATE crew SET status = 'INACTIVE' WHERE code = 'TDM-01';
UPDATE account SET status = 'LOCKED', lock_reason = 'Nghỉ việc', locked_at = now()
 WHERE id = (SELECT account_id FROM crew_member WHERE crew_id = crew_of('TDM-01') AND role = 'LEADER' AND valid_to IS NULL);
COMMIT;
SET ROLE vinacon_app;
SELECT pg_temp.expect_error('M04. Kích hoạt lại Tổ có Tổ trưởng Đã khóa bị chặn (FR-05 (4))',
       $q$SELECT set_app_context(acc('0900000001'), 'ADMIN', 'CREW_REACTIVATE');
          UPDATE crew SET status = 'ACTIVE' WHERE code = 'TDM-01'$q$, 'đổi Tổ trưởng trước');

-- M06: Công việc còn mở của Tổ theo dự án
SELECT pg_temp.check_eq('M06. crew_open_tasks liệt kê theo dự án (FR-05 (3))',
       (SELECT string_agg(project_code || ':' || open_count, ',') FROM crew_open_tasks(crew_of('TCT-01'))), 'NXA:1');

-- M07: mã Công việc do hệ thống cấp theo khu vực (GD-15)
BEGIN;
SELECT set_app_context(acc('0900000003'), 'COORDINATOR', 'TASK_CREATE');
INSERT INTO task (project_id, area_id, work_type_id, catalog_version_id, name, planned_start_date, due_date, created_by)
SELECT a.project_id, a.id, w.id, cv.id, 'Cốt thép móng Khu 1 đợt 2', DATE '2026-10-26', DATE '2026-10-28', acc('0900000003')
  FROM area a JOIN work_type w ON w.code = 'LCV-02' AND w.project_id = a.project_id
  JOIN catalog_version cv ON cv.work_type_id = w.id AND cv.status = 'EFFECTIVE'
 WHERE a.code = 'K1';
COMMIT;
SELECT pg_temp.check_eq('M07. Mã cấp tự động nối tiếp K1-002 (GD-15)',
       (SELECT max(code) FROM task WHERE name = 'Cốt thép móng Khu 1 đợt 2'), 'K1-003');

-- M08: khu vực ngừng dùng; đổi hạn Công việc đã giao không có lý do; Hoàn tất không đổi tên
BEGIN;
SELECT set_app_context(acc('0900000002'), 'PROJECT_MANAGER', 'AREA_DEACTIVATE');
UPDATE area SET is_active = false WHERE code = 'K3';
COMMIT;
SELECT pg_temp.expect_error('M08a. Lập Công việc ở khu vực Ngừng dùng bị chặn (FR-10 (4))',
       $q$SELECT set_app_context(acc('0900000004'), 'COORDINATOR', 'TASK_CREATE');
          INSERT INTO task (project_id, area_id, work_type_id, catalog_version_id, name, planned_start_date, due_date, created_by)
          SELECT a.project_id, a.id, w.id, cv.id, 'Thử', DATE '2026-11-01', DATE '2026-11-02', acc('0900000004')
            FROM area a JOIN work_type w ON w.code = 'LCV-02' AND w.project_id = a.project_id
            JOIN catalog_version cv ON cv.work_type_id = w.id AND cv.status = 'EFFECTIVE' WHERE a.code = 'K3'$q$, 'FR-10');
SELECT pg_temp.expect_error('M08b. Đổi hạn Công việc đã giao không có lý do bị chặn (FR-34)',
       $q$SELECT set_app_context(acc('0900000003'), 'COORDINATOR', 'TASK_CHANGE_PLAN');
          UPDATE task SET due_date = due_date + 1 WHERE code = 'K2-001'$q$, 'phải có lý do');
SELECT pg_temp.expect_error('M08c. Đổi tên Công việc Hoàn tất bị chặn (FR-34)',
       $q$SELECT set_app_context(acc('0900000003'), 'COORDINATOR', 'TASK_CHANGE_PLAN', 'Thử');
          UPDATE task SET name = 'Tên mới' WHERE code = 'K1-001'$q$, 'Hoàn tất hoặc Đã hủy');

-- M08d: Tạm dừng rồi Tiếp tục khi đang Thi công xong, rút lại vẫn về trạng thái trước lần báo (FR-28 (2))
BEGIN;
SELECT set_app_context(acc('0900000003'), 'COORDINATOR', 'ASSIGN');
INSERT INTO task (project_id, area_id, work_type_id, catalog_version_id, name, planned_start_date, due_date, created_by)
SELECT a.project_id, a.id, w.id, cv.id, 'Thử rút lại sau tạm dừng', DATE '2026-10-26', DATE '2026-10-28', acc('0900000003')
  FROM area a JOIN work_type w ON w.code = 'LCV-02' AND w.project_id = a.project_id
  JOIN catalog_version cv ON cv.work_type_id = w.id AND cv.status = 'EFFECTIVE' WHERE a.code = 'K1';
INSERT INTO crew_assignment (task_id, crew_id, assigned_by, accepted_by, accepted_at)
SELECT id, crew_of('TCT-01'), acc('0900000003'), acc('0900000011'), now() FROM task WHERE name = 'Thử rút lại sau tạm dừng';
UPDATE task SET status = 'AWAITING_ACCEPTANCE' WHERE name = 'Thử rút lại sau tạm dừng';
SELECT set_app_action('ACCEPT'); UPDATE task SET status = 'ACCEPTED' WHERE name = 'Thử rút lại sau tạm dừng';
SELECT set_app_action('CHECKLIST');
INSERT INTO checklist_result (task_id, checklist_item_id, version_id, result, recorded_by, recorded_at)
SELECT t.id, ci.id, t.catalog_version_id, 'PASS', acc('0900000011'), now() FROM task t JOIN checklist_item ci ON ci.version_id = t.catalog_version_id
 WHERE t.name = 'Thử rút lại sau tạm dừng';
SELECT set_app_action('START'); UPDATE task SET status = 'IN_PROGRESS' WHERE name = 'Thử rút lại sau tạm dừng';
SELECT set_app_action('REPORT_DONE'); UPDATE task SET status = 'CONSTRUCTION_DONE' WHERE name = 'Thử rút lại sau tạm dừng';
SELECT set_app_action('SUSPEND', 'Mưa'); UPDATE task SET status = 'SUSPENDED' WHERE name = 'Thử rút lại sau tạm dừng';
SELECT set_app_action('RESUME'); UPDATE task SET status = 'CONSTRUCTION_DONE' WHERE name = 'Thử rút lại sau tạm dừng';
SELECT set_app_action('WITHDRAW_DONE'); UPDATE task SET status = 'IN_PROGRESS' WHERE name = 'Thử rút lại sau tạm dừng';
COMMIT;
SELECT pg_temp.check_eq('M08d. Rút lại sau Tạm dừng, Tiếp tục về Đang thực hiện (FR-28 (2))',
       (SELECT status FROM task WHERE name = 'Thử rút lại sau tạm dừng'), 'IN_PROGRESS');

-- M09: Tổ trưởng rà checklist khi Công việc chưa Đã tiếp nhận
SELECT pg_temp.expect_error('M09. Rà điều kiện khi Công việc Hoàn tất bị chặn (FR-22)',
       $q$SELECT set_app_context(acc('0900000011'), 'CREW_LEADER', 'CHECKLIST');
          UPDATE checklist_result SET result = 'PASS', recorded_at = now() WHERE task_id = task_of('K1-001')$q$, 'FR-22');

-- M10: xét yêu cầu xem xét không có phản hồi
SELECT pg_temp.expect_error('M10. Xét yêu cầu xem xét không có phản hồi bị chặn (FR-21 (6))',
       $q$SELECT set_app_context(acc('0900000011'), 'CREW_LEADER', 'REVIEW_REQUEST_CREATE');
          INSERT INTO review_request (task_id, assignment_id, requested_by, reason_code) VALUES (task_of('K1-002'), active_assignment('K1-002'), acc('0900000013'), 'OVERLOADED');
          UPDATE review_request SET status = 'DECIDED', decision = 'KEEP', decided_by = acc('0900000003'), decided_at = now()
           WHERE task_id = task_of('K1-002') AND status = 'PENDING'$q$, 'ck_rr_response');

-- M11: xin miễn mục không bắt buộc
SELECT pg_temp.expect_error('M11. Xin miễn mục không bắt buộc bị chặn (FR-24)',
       $q$SELECT set_app_context(acc('0900000013'), 'CREW_LEADER', 'EXCEPTION_REQUEST');
          INSERT INTO start_exception (task_id, assignment_id, requested_by, reason, risk, mitigation)
          VALUES (task_of('K1-002'), active_assignment('K1-002'), acc('0900000013'), 'Thử', 'Thử', 'Thử');
          INSERT INTO start_exception_item (exception_id, checklist_item_id)
          SELECT max(ex.id), (SELECT min(ci.id) FROM checklist_item ci JOIN task t ON t.catalog_version_id = ci.version_id
                               WHERE t.code = 'K1-002' AND NOT ci.is_mandatory)
            FROM start_exception ex WHERE ex.task_id = task_of('K1-002')$q$, 'Chỉ xin miễn mục bắt buộc');

-- M12: lần kiểm thứ hai cho cùng yêu cầu được lưu dạng NOT_APPLIED, không đổi kết quả mới nhất
BEGIN;
SELECT set_app_context(acc('0900000006'), 'QC', 'INSPECTION_RECORD');
INSERT INTO inspection (request_id, task_id, inspection_point_id, crew_id, inspector_id, recorded_at, conclusion, apply_status)
SELECT r.id, r.task_id, r.inspection_point_id, crew_of('TCT-01'), acc('0900000006'), now(), 'FAIL', 'NOT_APPLIED'
  FROM inspection_request r WHERE r.task_id = task_of('K1-001') AND r.request_type = 'REINSPECT';
INSERT INTO criterion_result (inspection_id, criterion_id, result, defect_description)
SELECT i.id, c.id, 'FAIL', 'Ghi muộn khi mất kết nối' FROM inspection i JOIN inspection_criterion c ON c.point_id = i.inspection_point_id
 WHERE i.id = (SELECT max(id) FROM inspection);
INSERT INTO inspection_photo (inspection_id, file_key, file_sha256, size_bytes, taken_at, taken_by)
SELECT max(id), 'inspections/2026/10/late.jpg', repeat('c', 64), 300000, now(), acc('0900000006') FROM inspection;
COMMIT;
SELECT pg_temp.check_eq('M12. Lần kiểm đến muộn được lưu NOT_APPLIED; kết quả mới nhất vẫn Đạt (FR-53 (4))',
       (SELECT count(*) FILTER (WHERE apply_status = 'NOT_APPLIED') || '/' ||
               latest_conclusion(task_of('K1-001'), (SELECT inspection_point_id FROM inspection WHERE task_id = task_of('K1-001') LIMIT 1))
          FROM inspection WHERE task_id = task_of('K1-001')), '1/PASS');

-- M14: yêu cầu kiểm bổ sung khi Công việc chưa Đã báo cáo cấp tổ
SELECT pg_temp.expect_error('M14. Yêu cầu kiểm bổ sung khi Công việc Hoàn tất bị chặn (FR-42)',
       $q$SELECT set_app_context(acc('0900000003'), 'COORDINATOR', 'INSPECTION_REQUEST_SUPPLEMENTARY');
          INSERT INTO inspection_request (task_id, inspection_point_id, version_id, request_type, is_supplementary, created_by)
          SELECT t.id, pid('K1-001', 'AFTER'), t.catalog_version_id, 'AFTER', true, acc('0900000003') FROM task t WHERE t.code = 'K1-001'$q$,
       'FR-42');

-- M15: chuyển cấp vướng mắc phải có lý do; đếm số lần chuyển cấp
BEGIN;
SELECT set_app_context(acc('0900000011'), 'CREW_LEADER', 'ISSUE_CREATE');
INSERT INTO issue (task_id, crew_id, category, level, content, reporter_id, handler_id, recorded_at)
VALUES (task_of('K2-001'), crew_of('TCT-01'), 'SITE', 'COORDINATION', 'Hố móng M20 còn đọng nước', acc('0900000011'), acc('0900000003'), now());
SELECT set_app_context(acc('0900000003'), 'COORDINATOR', 'ISSUE_ESCALATE', 'Cần Quản lý dự án điều máy bơm');
UPDATE issue SET level = 'PROJECT', handler_id = acc('0900000002') WHERE content = 'Hố móng M20 còn đọng nước';
COMMIT;
SELECT pg_temp.check_eq('M15a. Chuyển cấp tăng số lần chuyển cấp (FR-47 (3))',
       (SELECT level || '/' || escalation_count FROM issue WHERE content = 'Hố móng M20 còn đọng nước'), 'PROJECT/1');
SELECT pg_temp.expect_error('M15b. Chuyển cấp không có lý do bị chặn (FR-30 (2))',
       $q$SELECT set_app_context(acc('0900000002'), 'PROJECT_MANAGER', 'ISSUE_ESCALATE');
          UPDATE issue SET level = 'COORDINATION', handler_id = acc('0900000003') WHERE content = 'Hố móng M20 còn đọng nước'$q$, 'FR-30');

-- M16: kết thúc vai trò Điều phối viên duy nhất của khu vực đang có Công việc mở
SELECT pg_temp.expect_error('M16. Kết thúc Điều phối viên duy nhất của K1, K2 bị chặn (FR-11 (3))',
       $q$SELECT set_app_context(acc('0900000002'), 'PROJECT_MANAGER', 'MEMBER_END');
          UPDATE project_member SET valid_to = now()
           WHERE account_id = acc('0900000003') AND role = 'COORDINATOR' AND valid_to IS NULL$q$, 'FR-11');

-- M17: hai bản Nháp cùng lúc cho một Loại công việc
SELECT pg_temp.expect_error('M17. Hai phiên bản Nháp của một Loại công việc bị chặn (Cần xác thực)',
       $q$SELECT set_app_context(acc('0900000005'), 'QC', 'CATALOG_DRAFT_CREATE');
          INSERT INTO catalog_version (work_type_id, version_no, drafted_by) SELECT id, 90, acc('0900000005') FROM work_type WHERE code = 'LCV-02';
          INSERT INTO catalog_version (work_type_id, version_no, drafted_by) SELECT id, 91, acc('0900000005') FROM work_type WHERE code = 'LCV-02'$q$,
       'uq_catalog_one_open');

-- M18: bảng theo dõi có cột lọc và cờ Cần chú ý
SELECT pg_temp.check_eq('M18. v_task_tracking có hạng mục, Loại công việc, nội dung vướng mắc chặn (FR-33)',
       (SELECT (section_id IS NOT NULL) || '/' || (work_type_id IS NOT NULL) || '/' || coalesce(oldest_blocking_content, '-')
          FROM v_task_tracking WHERE code = 'K1-001'), 'true/true/-');

-- M19: PPC lọc theo Loại công việc
SELECT pg_temp.check_eq('M19. PPC lọc theo Loại công việc không có Công việc thì không có số liệu (FR-45)',
       (SELECT planned::text FROM ppc((SELECT id FROM project WHERE code = 'NXA'), date '2026-10-12', NULL, NULL,
                                       (SELECT id FROM work_type WHERE code = 'LCV-07'))), '0');

RESET ROLE;
\echo
\echo '==================== KẾT QUẢ KIỂM CHỨNG (gồm 002) ===================='
SELECT label AS "Tình huống", outcome AS "Kết quả", left(detail, 110) AS "Chi tiết" FROM test_result WHERE outcome <> 'ĐẠT' OR label LIKE 'M%' ORDER BY no;
SELECT outcome AS "Kết quả", count(*) AS "Số tình huống" FROM test_result GROUP BY outcome;
