-- =====================================================================
-- KIỂM CHỨNG THIẾT KẾ CƠ SỞ DỮ LIỆU
-- Kịch bản vòng đời (SRS mục 4) và các tình huống vi phạm quy tắc
-- Chạy sau schema.sql và seed.sql
-- =====================================================================
SET search_path TO vinacon;

CREATE TEMP TABLE test_result (no serial, label text, outcome text, detail text);

-- Ghi kết quả so sánh
CREATE FUNCTION pg_temp.check_eq(p_label text, p_actual text, p_expected text) RETURNS void
LANGUAGE sql AS $$
    INSERT INTO test_result (label, outcome, detail)
    VALUES (p_label, CASE WHEN p_actual IS NOT DISTINCT FROM p_expected THEN 'ĐẠT' ELSE 'KHÔNG ĐẠT' END,
            'thực tế: ' || coalesce(p_actual, 'NULL') || ' | mong đợi: ' || coalesce(p_expected, 'NULL'))
$$;

-- Chạy một thao tác vi phạm, mong đợi bị chặn với thông báo chứa p_expect; mọi thay đổi được hoàn tác
CREATE FUNCTION pg_temp.expect_error(p_label text, p_sql text, p_expect text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    BEGIN
        EXECUTE p_sql;
        SET CONSTRAINTS ALL IMMEDIATE;
        RAISE EXCEPTION 'KHONG_BI_CHAN';
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO test_result (label, outcome, detail)
        VALUES (p_label,
                CASE WHEN SQLERRM <> 'KHONG_BI_CHAN' AND position(p_expect IN SQLERRM) > 0 THEN 'ĐẠT' ELSE 'KHÔNG ĐẠT' END,
                CASE WHEN SQLERRM = 'KHONG_BI_CHAN' THEN 'thao tác không bị chặn' ELSE SQLERRM END);
    END;
    SET CONSTRAINTS ALL DEFERRED;
END $$;

CREATE OR REPLACE FUNCTION task_of(p_code text) RETURNS bigint LANGUAGE sql STABLE AS
$$ SELECT id FROM task WHERE code = p_code $$;
CREATE OR REPLACE FUNCTION crew_of(p_code text) RETURNS bigint LANGUAGE sql STABLE AS
$$ SELECT id FROM crew WHERE code = p_code $$;
CREATE OR REPLACE FUNCTION pid(p_task text, p_timing text) RETURNS bigint LANGUAGE sql STABLE AS
$$ SELECT ip.id FROM inspection_point ip JOIN task t ON t.catalog_version_id = ip.version_id
    WHERE t.code = p_task AND ip.timing = p_timing ORDER BY ip.sort_order LIMIT 1 $$;
CREATE OR REPLACE FUNCTION active_assignment(p_task text) RETURNS bigint LANGUAGE sql STABLE AS
$$ SELECT a.id FROM crew_assignment a WHERE a.task_id = task_of(p_task) AND a.revoked_at IS NULL $$;

-- từ đây chạy bằng vai trò của máy chủ ứng dụng, để kiểm cả quyền mức cơ sở dữ liệu
GRANT ALL ON test_result TO vinacon_app;
GRANT USAGE ON SEQUENCE test_result_no_seq TO vinacon_app;
SET ROLE vinacon_app;

-- tài khoản dùng trong kịch bản
--   0900000002 Quản lý dự án   0900000003 Điều phối viên (K1, K2)   0900000004 Điều phối viên (khu khác)
--   0900000005, 0900000006 QC  0900000011 Tổ trưởng TCT-01            0900000013 Tổ trưởng TBT-01

-- =====================================================================
-- A. KỊCH BẢN VÒNG ĐỜI CÔNG VIỆC "CỐT THÉP MÓNG KHU 1"
--    (bảng 3.6.1 dòng 1, 2, 3, 5, 6, 9, 10, 8, 11, 13; một vướng mắc đủ bốn trạng thái; một lần đổi hạn)
-- =====================================================================

-- Dòng 1: Điều phối viên lập Công việc (FR-16)
BEGIN;
SELECT act(acc('0900000003'), 'CREATE', NULL, 'COORDINATOR');
INSERT INTO task (project_id, area_id, work_type_id, catalog_version_id, code, name, description,
                  planned_start_date, due_date, planned_quantity, unit, technical_requirements, reference_documents, created_by)
SELECT a.project_id, a.id, w.id, cv.id, v.code, v.name, v.descr, v.d0, v.d1, v.qty, v.unit, v.req, v.doc, acc('0900000003')
  FROM (VALUES
    ('K1-001', 'Cốt thép móng Khu 1', 'K1', 'LCV-02', 'Gia công, lắp dựng cốt thép 15 móng khung chính', DATE '2026-10-12', DATE '2026-10-16', 4.2, 'tấn', 'Thép CB400-V', 'KC-M-01 rev.2'),
    ('K1-002', 'Đổ bê tông móng Khu 1', 'K1', 'LCV-04', 'Đổ bê tông 15 móng khung chính', DATE '2026-10-19', DATE '2026-10-20', 38, 'm³', 'Bê tông B25', 'KC-M-01 rev.2'),
    ('K2-001', 'Cốt thép móng Khu 2', 'K2', 'LCV-02', 'Gia công, lắp dựng cốt thép 12 móng', DATE '2026-10-19', DATE '2026-10-23', 3.4, 'tấn', 'Thép CB400-V', 'KC-M-02 rev.1'),
      ('T1-001', 'Xây tường tầng 1 nhà văn phòng', 'T1', 'LCV-07', 'Xây tường bao và tường ngăn tầng 1', DATE '2026-10-19', DATE '2026-10-20', 85, 'm³', 'Gạch đặc mác 75', 'KT-01 rev.1'),
    ('T2-001', 'Xây tường tầng 2 nhà văn phòng', 'T2', 'LCV-07', 'Xây tường tầng 2', DATE '2026-11-16', DATE '2026-11-24', 70, 'm³', 'Gạch đặc mác 75', 'KT-02 rev.1')
  ) v(code, name, area, wt, descr, d0, d1, qty, unit, req, doc)
  JOIN area a ON a.code = v.area
  JOIN work_type w ON w.code = v.wt AND w.project_id = a.project_id
  JOIN catalog_version cv ON cv.work_type_id = w.id AND cv.status = 'EFFECTIVE';
SELECT act(acc('0900000003'), 'ADD_PREDECESSOR', NULL, 'COORDINATOR');
INSERT INTO task_predecessor (task_id, predecessor_id, project_id, created_by)
VALUES (task_of('K1-002'), task_of('K1-001'), (SELECT project_id FROM task WHERE code = 'K1-002'), acc('0900000003'));
COMMIT;
SELECT pg_temp.check_eq('A1. Lập Công việc: trạng thái Chưa phân tổ, có dòng lịch sử dòng 1',
       (SELECT status || '/' || (SELECT rule_no FROM task_status_history WHERE task_id = t.id) FROM task t WHERE code = 'K1-001'),
       'UNASSIGNED/1');

-- Dòng 2: giao cho Tổ cốt thép 1 (FR-18)
BEGIN;
SELECT act(acc('0900000003'), 'ASSIGN', NULL, 'COORDINATOR');
INSERT INTO crew_assignment (task_id, crew_id, assigned_by) VALUES (task_of('K1-001'), crew_of('TCT-01'), acc('0900000003'));
UPDATE task SET status = 'AWAITING_ACCEPTANCE' WHERE code = 'K1-001';
COMMIT;

-- Dòng 3: Tổ trưởng tiếp nhận (FR-19)
BEGIN;
SELECT act(acc('0900000011'), 'ACCEPT', NULL, 'CREW_LEADER');
UPDATE crew_assignment SET accepted_by = acc('0900000011'), accepted_at = now() WHERE id = active_assignment('K1-001');
UPDATE task SET status = 'ACCEPTED' WHERE code = 'K1-001';
COMMIT;

-- Đổi hạn (FR-34): lưu giá trị cũ, mới, lý do
BEGIN;
SELECT act(acc('0900000003'), 'CHANGE_SCHEDULE', 'Lô thép về muộn một ngày', 'COORDINATOR');
UPDATE task SET due_date = DATE '2026-10-17' WHERE code = 'K1-001';
COMMIT;
SELECT pg_temp.check_eq('A2. Đổi hạn ghi giá trị cũ, mới, lý do vào nhật ký truy vết',
       (SELECT old_values ->> 'due_date' || ' → ' || (new_values ->> 'due_date') || ' | ' || reason
          FROM audit_log WHERE object_type = 'task' AND object_id = task_of('K1-001')::text AND action = 'CHANGE_SCHEDULE'),
       '2026-10-16 → 2026-10-17 | Lô thép về muộn một ngày');

-- Bắt đầu khi chưa rà checklist: bị chặn, liệt kê điều kiện thiếu (FR-25)
BEGIN;
SELECT act(acc('0900000011'), 'START', NULL, 'CREW_LEADER');
SELECT pg_temp.expect_error('A3. Bắt đầu khi mục bắt buộc chưa Đạt bị chặn (FR-25)',
       $q$UPDATE task SET status = 'IN_PROGRESS' WHERE code = 'K1-001'$q$, 'FR-25');
COMMIT;

-- Tổ trưởng rà checklist, ghi Đạt mọi mục (FR-22); dòng 5: Bắt đầu (FR-25)
BEGIN;
SELECT act(acc('0900000011'), 'CHECKLIST', NULL, 'CREW_LEADER');
INSERT INTO checklist_result (task_id, checklist_item_id, version_id, result, recorded_by, recorded_at)
SELECT t.id, ci.id, t.catalog_version_id, 'PASS', acc('0900000011'), now()
  FROM task t JOIN checklist_item ci ON ci.version_id = t.catalog_version_id WHERE t.code = 'K1-001';
SELECT act(acc('0900000011'), 'START', NULL, 'CREW_LEADER');
UPDATE task SET status = 'IN_PROGRESS' WHERE code = 'K1-001';
COMMIT;

-- Cập nhật tiến độ kèm nhật ký (FR-26, FR-27); bản gửi lại trùng mã gửi từ máy bị từ chối (FR-53)
BEGIN;
SELECT act(acc('0900000011'), 'PROGRESS', NULL, 'CREW_LEADER');
INSERT INTO progress_update (task_id, step, quantity_today, recorded_by, recorded_at, client_uuid)
VALUES (task_of('K1-001'), 'P50', 2.0, acc('0900000011'), now() - interval '10 minutes', '11111111-1111-1111-1111-111111111111');
INSERT INTO daily_log (task_id, log_date, content, worker_count, progress_update_id, recorded_by, recorded_at, client_uuid)
SELECT task_of('K1-001'), vn_today(), 'Lắp dựng thép móng M1–M8', 6, id, acc('0900000011'), now() - interval '10 minutes',
       '22222222-2222-2222-2222-222222222222'
  FROM progress_update WHERE client_uuid = '11111111-1111-1111-1111-111111111111';
COMMIT;
SELECT pg_temp.check_eq('A4. Tiến độ: bước và khối lượng cộng dồn trên Công việc',
       (SELECT progress_step || ' ' || cumulative_quantity || '/' || planned_quantity FROM task WHERE code = 'K1-001'),
       'P50 2.000/4.200');
SELECT pg_temp.expect_error('A5. Gửi lại bản ghi tiến độ cùng mã gửi từ máy không tạo trùng (FR-53)',
       $q$INSERT INTO progress_update (task_id, step, quantity_today, recorded_by, recorded_at, client_uuid)
          VALUES (task_of('K1-001'), 'P50', 2.0, acc('0900000011'), now(), '11111111-1111-1111-1111-111111111111')$q$,
       'uq_pu_client');

-- Dòng 6: báo Thi công xong, mốc sau thi công vào hàng chờ (FR-28); rút lại khi bấm nhầm (dòng 7)
BEGIN;
SELECT act(acc('0900000011'), 'REPORT_DONE', NULL, 'CREW_LEADER');
UPDATE task SET status = 'CONSTRUCTION_DONE' WHERE code = 'K1-001';
INSERT INTO inspection_request (task_id, inspection_point_id, version_id, request_type, created_by)
SELECT t.id, pid('K1-001', 'AFTER'), t.catalog_version_id, 'AFTER', acc('0900000011') FROM task t WHERE t.code = 'K1-001';
COMMIT;
BEGIN;
SELECT act(acc('0900000011'), 'WITHDRAW_DONE', 'Bấm nhầm', 'CREW_LEADER');
UPDATE task SET status = 'IN_PROGRESS' WHERE code = 'K1-001';
UPDATE inspection_request SET status = 'WITHDRAWN', closed_at = now(), withdraw_reason = 'Tổ trưởng rút lại Thi công xong'
 WHERE task_id = task_of('K1-001') AND status = 'WAITING';
COMMIT;
BEGIN;
SELECT act(acc('0900000011'), 'PROGRESS', NULL, 'CREW_LEADER');
INSERT INTO progress_update (task_id, step, quantity_today, recorded_by, recorded_at)
VALUES (task_of('K1-001'), 'NEAR_DONE', 2.2, acc('0900000011'), now());
SELECT act(acc('0900000011'), 'REPORT_DONE', NULL, 'CREW_LEADER');
UPDATE task SET status = 'CONSTRUCTION_DONE' WHERE code = 'K1-001';
INSERT INTO inspection_request (task_id, inspection_point_id, version_id, request_type, created_by)
SELECT t.id, pid('K1-001', 'AFTER'), t.catalog_version_id, 'AFTER', acc('0900000011') FROM task t WHERE t.code = 'K1-001';
COMMIT;
SELECT pg_temp.check_eq('A6. Hàng chờ kiểm có mốc sau thi công của K1-001 (FR-37)',
       (SELECT point_name || ' / ' || request_type FROM v_inspection_queue WHERE task_code = 'K1-001'),
       'Kiểm cốt thép và bu lông neo / AFTER');

-- Vướng mắc đi đủ bốn trạng thái (bảng 3.6.2)
BEGIN;
SELECT act(acc('0900000011'), 'ISSUE_CREATE', NULL, 'CREW_LEADER');
INSERT INTO issue (task_id, crew_id, category, level, content, is_blocking, reporter_id, handler_id, recorded_at)
VALUES (task_of('K1-001'), crew_of('TCT-01'), 'MATERIAL', 'COORDINATION', 'Thiếu 20 con kê đệm cho móng M12–M15', true,
        acc('0900000011'), acc('0900000003'), now());
COMMIT;
BEGIN;
SELECT act(acc('0900000003'), 'ISSUE_ACCEPT', NULL, 'COORDINATOR');
UPDATE issue SET status = 'IN_PROGRESS' WHERE task_id = task_of('K1-001');
SELECT act(acc('0900000003'), 'ISSUE_RESOLVE', NULL, 'COORDINATOR');
UPDATE issue SET status = 'RESOLVED', resolution = 'Đã điều 20 con kê từ kho công trường' WHERE task_id = task_of('K1-001');
COMMIT;
BEGIN;
SELECT act(acc('0900000011'), 'ISSUE_CLOSE', NULL, 'CREW_LEADER');
UPDATE issue SET status = 'CLOSED' WHERE task_id = task_of('K1-001');
COMMIT;
SELECT pg_temp.check_eq('A7. Vướng mắc: đủ thời điểm Mới, Đang xử lý, Đã xử lý, Đã đóng',
       (SELECT status || ' ' || (accepted_at IS NOT NULL) || (resolved_at IS NOT NULL) || (closed_at IS NOT NULL)
          FROM issue WHERE task_id = task_of('K1-001')),
       'CLOSED truetruetrue');

-- Dòng 9: QC kiểm Không đạt, có mô tả lỗi và ảnh (FR-38; RL-10, RL-11)
BEGIN;
SELECT act(acc('0900000005'), 'INSPECT', NULL, 'QC');
INSERT INTO inspection (request_id, task_id, inspection_point_id, crew_id, inspector_id, recorded_at, conclusion, remark)
SELECT r.id, r.task_id, r.inspection_point_id, crew_of('TCT-01'), acc('0900000005'), now(), 'FAIL', 'Kiểm 15 móng'
  FROM inspection_request r WHERE r.task_id = task_of('K1-001') AND r.status = 'WAITING';
INSERT INTO criterion_result (inspection_id, criterion_id, result, defect_description)
SELECT i.id, c.id, CASE WHEN c.sort_order = 2 THEN 'FAIL' ELSE 'PASS' END,
       CASE WHEN c.sort_order = 2 THEN 'Thiếu con kê góc A1 móng M3' END
  FROM inspection i JOIN inspection_criterion c ON c.point_id = i.inspection_point_id WHERE i.task_id = task_of('K1-001');
INSERT INTO inspection_photo (inspection_id, criterion_result_id, file_key, file_sha256, size_bytes, taken_at, taken_by)
SELECT i.id, r.id, 'inspections/2026/10/ct-k1-m3-a1.jpg', repeat('a', 64), 412000, now(), acc('0900000005')
  FROM inspection i JOIN criterion_result r ON r.inspection_id = i.id AND r.result = 'FAIL' WHERE i.task_id = task_of('K1-001');
SELECT set_config('app.inspection_id', (SELECT max(id)::text FROM inspection WHERE task_id = task_of('K1-001')), true);
SELECT set_config('app.action', 'INSPECT_FAIL', true);
UPDATE task SET status = 'REWORK_REQUIRED' WHERE code = 'K1-001';
COMMIT;

-- Dòng 10: Tổ sửa, báo đã khắc phục; mốc vào lại hàng chờ, loại kiểm lại (FR-39)
BEGIN;
SELECT act(acc('0900000011'), 'REPORT_FIXED', NULL, 'CREW_LEADER');
UPDATE task SET status = 'CONSTRUCTION_DONE' WHERE code = 'K1-001';
INSERT INTO inspection_request (task_id, inspection_point_id, version_id, request_type, created_by)
SELECT t.id, pid('K1-001', 'AFTER'), t.catalog_version_id, 'REINSPECT', acc('0900000011') FROM task t WHERE t.code = 'K1-001';
COMMIT;

-- Dòng 8: QC khác kiểm lại Đạt; lần kiểm mới nối với lần trước (FR-39; RL-10)
BEGIN;
SELECT act(acc('0900000006'), 'INSPECT', NULL, 'QC');
INSERT INTO inspection (request_id, task_id, inspection_point_id, crew_id, inspector_id, recorded_at, conclusion)
SELECT r.id, r.task_id, r.inspection_point_id, crew_of('TCT-01'), acc('0900000006'), now(), 'PASS'
  FROM inspection_request r WHERE r.task_id = task_of('K1-001') AND r.status = 'WAITING';
INSERT INTO criterion_result (inspection_id, criterion_id, result)
SELECT i.id, c.id, 'PASS' FROM inspection i JOIN inspection_criterion c ON c.point_id = i.inspection_point_id
 WHERE i.task_id = task_of('K1-001') AND i.inspector_id = acc('0900000006');
SELECT set_config('app.inspection_id', (SELECT max(id)::text FROM inspection WHERE task_id = task_of('K1-001')), true);
SELECT set_config('app.action', 'INSPECT_PASS', true);
UPDATE task SET status = 'PASSED' WHERE code = 'K1-001';
COMMIT;
SELECT pg_temp.check_eq('A8. Lần kiểm lại liên kết lần Không đạt trước, lần cũ giữ nguyên (RL-10)',
       (SELECT p.conclusion || ' → ' || i.conclusion FROM inspection i JOIN inspection p ON p.id = i.previous_inspection_id
         WHERE i.task_id = task_of('K1-001')),
       'FAIL → PASS');

-- Dòng 11: Tổ trưởng gửi báo cáo cấp tổ (FR-41)
BEGIN;
SELECT act(acc('0900000011'), 'SUBMIT_REPORT', NULL, 'CREW_LEADER');
INSERT INTO crew_report (task_id, summary, submitted_by)
VALUES (task_of('K1-001'), 'Cốt thép móng Khu 1 – Tổ cốt thép 1; khối lượng 4,2/4,2 tấn', acc('0900000011'));
UPDATE task SET status = 'CREW_REPORTED' WHERE code = 'K1-001';
COMMIT;

-- Còn vướng mắc chưa đóng thì chưa xác nhận Hoàn tất (RL-17); Tổ trưởng không tự xác nhận (RL-05)
BEGIN;
SELECT act(acc('0900000003'), 'ISSUE_CREATE', NULL, 'COORDINATOR');
INSERT INTO issue (task_id, crew_id, category, level, content, reporter_id, handler_id, recorded_at)
VALUES (task_of('K1-001'), crew_of('TCT-01'), 'OTHER', 'CREW', 'Dọn đầu thép thừa quanh móng M15', acc('0900000003'), acc('0900000011'), now());
COMMIT;
BEGIN;
SELECT act(acc('0900000003'), 'CONFIRM_COMPLETE', NULL, 'COORDINATOR');
SELECT pg_temp.expect_error('A9. Xác nhận Hoàn tất khi còn vướng mắc chưa đóng bị chặn (RL-17)',
       $q$UPDATE task SET status = 'COMPLETED' WHERE code = 'K1-001'$q$, 'OPEN_ISSUE');
SELECT act(acc('0900000011'), 'CONFIRM_COMPLETE', NULL, 'COORDINATOR');
SELECT pg_temp.expect_error('A10. Tổ trưởng của Tổ thực hiện không tự xác nhận Hoàn tất (RL-05)',
       $q$UPDATE task SET status = 'COMPLETED' WHERE code = 'K1-001'$q$, 'SELF_CONFIRM');
COMMIT;
BEGIN;
SELECT act(acc('0900000011'), 'ISSUE_RESOLVE', NULL, 'CREW_LEADER');
UPDATE issue SET status = 'RESOLVED', resolution = 'Đã dọn' WHERE task_id = task_of('K1-001') AND status = 'NEW';
SELECT act(acc('0900000003'), 'ISSUE_CLOSE', NULL, 'COORDINATOR');
UPDATE issue SET status = 'CLOSED' WHERE task_id = task_of('K1-001') AND status = 'RESOLVED';
COMMIT;

-- Dòng 13: Điều phối viên xác nhận Hoàn tất (FR-42)
BEGIN;
SELECT act(acc('0900000003'), 'CONFIRM_COMPLETE', NULL, 'COORDINATOR');
UPDATE task SET status = 'COMPLETED' WHERE code = 'K1-001';
COMMIT;
SELECT pg_temp.check_eq('A11. Chuỗi chuyển trạng thái của K1-001 theo số dòng bảng 3.6.1',
       (SELECT string_agg(rule_no::text, ',' ORDER BY id) FROM task_status_history WHERE task_id = task_of('K1-001')),
       '1,2,3,5,6,7,6,9,10,8,11,13');

-- =====================================================================
-- B. ĐIỀU KIỆN BẮT ĐẦU, NGOẠI LỆ, VIỆC TIỀN NHIỆM (Công việc K1-002)
-- =====================================================================
BEGIN;
SELECT act(acc('0900000003'), 'ASSIGN', NULL, 'COORDINATOR');
INSERT INTO crew_assignment (task_id, crew_id, assigned_by) VALUES (task_of('K1-002'), crew_of('TBT-01'), acc('0900000003'));
UPDATE task SET status = 'AWAITING_ACCEPTANCE' WHERE code = 'K1-002';
SELECT act(acc('0900000013'), 'ACCEPT', NULL, 'CREW_LEADER');
UPDATE crew_assignment SET accepted_by = acc('0900000013'), accepted_at = now() WHERE id = active_assignment('K1-002');
UPDATE task SET status = 'ACCEPTED' WHERE code = 'K1-002';
SELECT act(acc('0900000013'), 'CHECKLIST', NULL, 'CREW_LEADER');
INSERT INTO checklist_result (task_id, checklist_item_id, version_id, result, recorded_by, recorded_at)
SELECT t.id, ci.id, t.catalog_version_id,
       CASE WHEN ci.content LIKE 'Cấp phối%' OR ci.item_group = 'SAFETY' THEN 'NOT_PASS' ELSE 'PASS' END,
       acc('0900000013'), now()
  FROM task t JOIN checklist_item ci ON ci.version_id = t.catalog_version_id WHERE t.code = 'K1-002';
COMMIT;
SELECT pg_temp.check_eq('B1. Danh sách điều kiện còn thiếu khi Bắt đầu (FR-25)',
       (SELECT string_agg(kind, ',' ORDER BY kind, ref_id) FROM start_blockers(task_of('K1-002'))),
       'BEFORE_POINT,CHECKLIST,CHECKLIST');

BEGIN;
SELECT act(acc('0900000013'), 'REQUEST_EXCEPTION', NULL, 'CREW_LEADER');
INSERT INTO start_exception (task_id, assignment_id, requested_by, reason, risk, mitigation)
VALUES (task_of('K1-002'), active_assignment('K1-002'), acc('0900000013'), 'Cần đổ trước mưa', 'Cấp phối chưa có phiếu chấp thuận bản giấy',
        'Trạm trộn gửi phiếu trước 8 giờ, QC đối chiếu tại cổng');
SELECT pg_temp.expect_error('B2. Xin miễn mục bắt buộc nhóm an toàn bị từ chối (RL-08, CT-03)',
       $q$INSERT INTO start_exception_item (exception_id, checklist_item_id)
          SELECT max(ex.id), (SELECT ci.id FROM checklist_item ci JOIN task t ON t.catalog_version_id = ci.version_id
                               WHERE t.code = 'K1-002' AND ci.item_group = 'SAFETY')
            FROM start_exception ex WHERE ex.task_id = task_of('K1-002')$q$, 'RL-08');
INSERT INTO start_exception_item (exception_id, checklist_item_id)
SELECT max(ex.id), (SELECT ci.id FROM checklist_item ci JOIN task t ON t.catalog_version_id = ci.version_id
                     WHERE t.code = 'K1-002' AND ci.content LIKE 'Cấp phối%')
  FROM start_exception ex WHERE ex.task_id = task_of('K1-002');
COMMIT;
BEGIN;
SELECT act(acc('0900000002'), 'APPROVE_EXCEPTION', NULL, 'PROJECT_MANAGER');
UPDATE start_exception SET status = 'APPROVED', decided_by = acc('0900000002'), decided_at = now(),
       decision_note = 'Đồng ý, QC đối chiếu phiếu tại cổng' WHERE task_id = task_of('K1-002');
UPDATE checklist_result cr SET waived_by_exception_id = ex.id
  FROM start_exception ex JOIN start_exception_item ei ON ei.exception_id = ex.id
 WHERE ex.task_id = task_of('K1-002') AND cr.task_id = ex.task_id AND cr.checklist_item_id = ei.checklist_item_id;
COMMIT;
SELECT pg_temp.check_eq('B3. Mục đã được miễn không còn chặn; mục an toàn và mốc trước thi công vẫn chặn',
       (SELECT string_agg(kind, ',' ORDER BY kind) FROM start_blockers(task_of('K1-002'))),
       'BEFORE_POINT,CHECKLIST');

-- Mốc trước thi công: Không đạt không đổi trạng thái Công việc (RL-07)
BEGIN;
SELECT act(acc('0900000013'), 'REQUEST_INSPECTION', NULL, 'CREW_LEADER');
INSERT INTO inspection_request (task_id, inspection_point_id, version_id, request_type, created_by)
SELECT t.id, pid('K1-002', 'BEFORE'), t.catalog_version_id, 'BEFORE', acc('0900000013') FROM task t WHERE t.code = 'K1-002';
SELECT act(acc('0900000005'), 'INSPECT', NULL, 'QC');
INSERT INTO inspection (request_id, task_id, inspection_point_id, crew_id, inspector_id, recorded_at, conclusion)
SELECT r.id, r.task_id, r.inspection_point_id, crew_of('TBT-01'), acc('0900000005'), now(), 'FAIL'
  FROM inspection_request r WHERE r.task_id = task_of('K1-002') AND r.status = 'WAITING';
INSERT INTO criterion_result (inspection_id, criterion_id, result, defect_description)
SELECT i.id, c.id, CASE WHEN c.sort_order = 1 THEN 'FAIL' ELSE 'PASS' END,
       CASE WHEN c.sort_order = 1 THEN 'Hố móng M5 còn đọng nước' END
  FROM inspection i JOIN inspection_criterion c ON c.point_id = i.inspection_point_id WHERE i.task_id = task_of('K1-002');
INSERT INTO inspection_photo (inspection_id, file_key, file_sha256, size_bytes, taken_at, taken_by)
SELECT i.id, 'inspections/2026/10/bt-k1-m5.jpg', repeat('b', 64), 380000, now(), acc('0900000005')
  FROM inspection i WHERE i.task_id = task_of('K1-002');
COMMIT;
SELECT pg_temp.check_eq('B4. Mốc trước thi công Không đạt: Công việc vẫn Đã tiếp nhận (RL-07)',
       (SELECT status FROM task WHERE code = 'K1-002'), 'ACCEPTED');

-- =====================================================================
-- C. TẠM DỪNG, TIẾP TỤC (dòng 15, 16; RL-15) VÀ HỦY (dòng 17)
-- =====================================================================
BEGIN;
SELECT act(acc('0900000003'), 'ASSIGN', NULL, 'COORDINATOR');
INSERT INTO crew_assignment (task_id, crew_id, assigned_by) VALUES (task_of('K2-001'), crew_of('TCT-01'), acc('0900000003'));
UPDATE task SET status = 'AWAITING_ACCEPTANCE' WHERE code = 'K2-001';
SELECT act(acc('0900000011'), 'ACCEPT', NULL, 'CREW_LEADER');
UPDATE crew_assignment SET accepted_by = acc('0900000011'), accepted_at = now() WHERE id = active_assignment('K2-001');
UPDATE task SET status = 'ACCEPTED' WHERE code = 'K2-001';
SELECT act(acc('0900000003'), 'SUSPEND', 'Mưa lớn, hố móng ngập', 'COORDINATOR');
UPDATE task SET status = 'SUSPENDED' WHERE code = 'K2-001';
COMMIT;
-- giả lập lần tạm dừng bắt đầu từ 3 ngày trước (dữ liệu thử)
INSERT INTO task_status_history (task_id, rule_no, action, from_status, to_status, changed_by, changed_at, reason)
VALUES (task_of('K2-001'), 15, 'SUSPEND', 'ACCEPTED', 'SUSPENDED', acc('0900000003'), now() - interval '3 days', 'Mưa lớn, hố móng ngập');
BEGIN;
SELECT act(acc('0900000003'), 'RESUME', NULL, 'COORDINATOR');
SELECT pg_temp.expect_error('C1. Tiếp tục phải về đúng trạng thái trước khi dừng (dòng 16)',
       $q$UPDATE task SET status = 'IN_PROGRESS' WHERE code = 'K2-001'$q$, 'FR-35');
UPDATE task SET status = 'ACCEPTED' WHERE code = 'K2-001';
COMMIT;
SELECT pg_temp.check_eq('C2. Số ngày dừng cộng vào hạn hiệu lực (RL-15)',
       (SELECT due_date || ' + ' || suspended_days || ' = ' || effective_due_date FROM task WHERE code = 'K2-001'),
       '2026-10-23 + 3 = 2026-10-26');

BEGIN;
SELECT act(acc('0900000002'), 'CANCEL', NULL, 'PROJECT_MANAGER');
SELECT pg_temp.expect_error('C3. Hủy không có lý do bị chặn (RL-14)',
       $q$UPDATE task SET status = 'CANCELLED' WHERE code = 'T1-001'$q$, 'RL-14');
SELECT act(acc('0900000002'), 'CANCEL', 'Chủ đầu tư đổi vật liệu tường tầng 1', 'PROJECT_MANAGER');
UPDATE task SET status = 'CANCELLED' WHERE code = 'T1-001';
COMMIT;
SELECT pg_temp.check_eq('C4. Hủy giữ lịch sử, ghi lý do (dòng 17)',
       (SELECT to_status || ' | ' || reason FROM task_status_history WHERE task_id = task_of('T1-001') AND rule_no = 17),
       'CANCELLED | Chủ đầu tư đổi vật liệu tường tầng 1');

-- =====================================================================
-- D. THỬ VI PHẠM QUY TẮC: MỌI THAO TÁC DƯỚI ĐÂY PHẢI BỊ CHẶN
-- =====================================================================
BEGIN;
SELECT act(acc('0900000003'), 'ASSIGN', NULL, 'COORDINATOR');
SELECT pg_temp.expect_error('D1. Một Công việc có hai phân công hiệu lực (RL-01)',
       $q$INSERT INTO crew_assignment (task_id, crew_id, assigned_by) VALUES (task_of('K2-001'), crew_of('TBT-01'), acc('0900000003'))$q$,
       'uq_assignment_active');
SELECT act(acc('0900000003'), 'START', NULL, 'COORDINATOR');
SELECT pg_temp.expect_error('D2. Chuyển trạng thái ngoài bảng 3.6.1 (Chưa phân tổ → Đang thực hiện)',
       $q$UPDATE task SET status = 'IN_PROGRESS' WHERE code = 'T2-001'$q$, '3.6.1');
SELECT act(acc('0900000005'), 'EDIT_CATALOG', NULL, 'QC');
SELECT pg_temp.expect_error('D3. Sửa mục checklist của phiên bản đã ban hành (RL-06)',
       $q$UPDATE checklist_item SET content = 'Sửa nội dung' WHERE id = (SELECT min(id) FROM checklist_item)$q$, 'RL-06');
SELECT act(acc('0900000003'), 'ADD_PREDECESSOR', NULL, 'COORDINATOR');
SELECT pg_temp.expect_error('D4. Công việc tự làm việc tiền nhiệm của chính nó (FR-17)',
       $q$INSERT INTO task_predecessor (task_id, predecessor_id, project_id, created_by)
          SELECT id, id, project_id, acc('0900000003') FROM task WHERE code = 'T2-001'$q$, 'FR-17');
SELECT act(acc('0900000011'), 'INSPECT', NULL, 'QC');
SELECT pg_temp.expect_error('D5. Tổ trưởng của Tổ thực hiện ghi lần kiểm (RL-05)',
       $q$INSERT INTO inspection (request_id, task_id, inspection_point_id, crew_id, inspector_id, recorded_at, conclusion)
          SELECT r.id, r.task_id, r.inspection_point_id, crew_of('TCT-01'), acc('0900000011'), now(), 'PASS'
            FROM inspection_request r WHERE r.task_id = task_of('K1-001') ORDER BY r.id DESC LIMIT 1$q$, 'RL-05');
SELECT act(acc('0900000013'), 'REQUEST_INSPECTION', NULL, 'CREW_LEADER');
INSERT INTO inspection_request (task_id, inspection_point_id, version_id, request_type, created_by)
SELECT t.id, pid('K1-002', 'BEFORE'), t.catalog_version_id, 'BEFORE', acc('0900000013') FROM task t WHERE t.code = 'K1-002';
SELECT act(acc('0900000005'), 'INSPECT', NULL, 'QC');
SELECT pg_temp.expect_error('D6. Lần kiểm Không đạt không có ảnh (RL-11)',
       $q$INSERT INTO inspection (request_id, task_id, inspection_point_id, crew_id, inspector_id, recorded_at, conclusion)
          SELECT r.id, r.task_id, r.inspection_point_id, crew_of('TBT-01'), acc('0900000005'), now(), 'FAIL'
            FROM inspection_request r WHERE r.task_id = task_of('K1-002') AND r.status = 'WAITING';
          INSERT INTO criterion_result (inspection_id, criterion_id, result, defect_description)
          SELECT i.id, c.id, 'FAIL', 'Cốp pha hở chân' FROM inspection i JOIN inspection_criterion c ON c.point_id = i.inspection_point_id
           WHERE i.id = (SELECT max(id) FROM inspection)$q$, 'RL-11');
SELECT pg_temp.expect_error('D7. Lần kiểm chấm thiếu tiêu chí (FR-38)',
       $q$INSERT INTO inspection (request_id, task_id, inspection_point_id, crew_id, inspector_id, recorded_at, conclusion)
          SELECT r.id, r.task_id, r.inspection_point_id, crew_of('TBT-01'), acc('0900000005'), now(), 'PASS'
            FROM inspection_request r WHERE r.task_id = task_of('K1-002') AND r.status = 'WAITING'$q$, 'FR-38');
SELECT pg_temp.expect_error('D8. Kết luận Đạt khi có tiêu chí Không đạt (FR-38)',
       $q$INSERT INTO inspection (request_id, task_id, inspection_point_id, crew_id, inspector_id, recorded_at, conclusion)
          SELECT r.id, r.task_id, r.inspection_point_id, crew_of('TBT-01'), acc('0900000005'), now(), 'PASS'
            FROM inspection_request r WHERE r.task_id = task_of('K1-002') AND r.status = 'WAITING';
          INSERT INTO criterion_result (inspection_id, criterion_id, result, defect_description)
          SELECT i.id, c.id, CASE WHEN c.sort_order = 1 THEN 'FAIL' ELSE 'PASS' END,
                 CASE WHEN c.sort_order = 1 THEN 'Còn nước' END
            FROM inspection i JOIN inspection_criterion c ON c.point_id = i.inspection_point_id
           WHERE i.id = (SELECT max(id) FROM inspection)$q$, 'FR-38');
SELECT pg_temp.expect_error('D9. Tiêu chí Không đạt không có mô tả lỗi (FR-38)',
       $q$INSERT INTO inspection (request_id, task_id, inspection_point_id, crew_id, inspector_id, recorded_at, conclusion)
          SELECT r.id, r.task_id, r.inspection_point_id, crew_of('TBT-01'), acc('0900000005'), now(), 'FAIL'
            FROM inspection_request r WHERE r.task_id = task_of('K1-002') AND r.status = 'WAITING';
          INSERT INTO criterion_result (inspection_id, criterion_id, result)
          SELECT i.id, c.id, 'FAIL' FROM inspection i JOIN inspection_criterion c ON c.point_id = i.inspection_point_id
           WHERE i.id = (SELECT max(id) FROM inspection)$q$, 'ck_crit_defect');
SELECT pg_temp.expect_error('D10. Sửa lần kiểm đã ghi, kể cả chủ sở hữu bảng (RL-10, NFR-16)',
       $q$RESET ROLE; UPDATE inspection SET conclusion = 'PASS' WHERE conclusion = 'FAIL'$q$, 'NFR-16');
SELECT pg_temp.expect_error('D11. Xóa ảnh kiểm, kể cả chủ sở hữu bảng (NFR-16)',
       $q$RESET ROLE; DELETE FROM inspection_photo$q$, 'NFR-16');
SELECT pg_temp.expect_error('D12. Bổ sung kết quả tiêu chí vào lần kiểm đã ghi (RL-10)',
       $q$INSERT INTO criterion_result (inspection_id, criterion_id, result)
          SELECT min(i.id), (SELECT min(c.id) FROM inspection_criterion c), 'PASS' FROM inspection i$q$, 'RL-10');
SELECT pg_temp.expect_error('D13. Sửa nhật ký công trường, kể cả chủ sở hữu bảng (FR-27)',
       $q$RESET ROLE; UPDATE daily_log SET content = 'Sửa'$q$, 'NFR-16');
SELECT pg_temp.expect_error('D14. Xóa nhật ký truy vết, kể cả chủ sở hữu bảng (FR-52)',
       $q$RESET ROLE; DELETE FROM audit_log$q$, 'NFR-16');
SELECT pg_temp.expect_error('D15. Xóa tài khoản, kể cả chủ sở hữu bảng (RL-19)',
       $q$RESET ROLE; DELETE FROM account WHERE phone = '0900000016'$q$, 'RL-19');
SELECT act(acc('0900000001'), 'ADD_LEADER', NULL, 'ADMIN');
SELECT pg_temp.expect_error('D16. Tổ có hai Tổ trưởng hiệu lực (RL-03)',
       $q$INSERT INTO crew_member (crew_id, full_name, role, account_id) VALUES (crew_of('TCT-01'), 'Tạ Văn Khánh', 'LEADER', acc('0900000016'))$q$,
       'uq_crew_one_leader');
SELECT pg_temp.expect_error('D17. Tổ đang Hoạt động không còn Tổ trưởng (RL-03)',
       $q$UPDATE crew_member SET valid_to = vn_today() WHERE crew_id = crew_of('TNE-01') AND role = 'LEADER'$q$, 'RL-03');
SELECT act(acc('0900000003'), 'DELETE_TASK', NULL, 'COORDINATOR');
SELECT pg_temp.expect_error('D18. Xóa Công việc đã từng giao (FR-16)',
       $q$DELETE FROM task WHERE code = 'K2-001'$q$, 'FR-16');
SELECT act(acc('0900000011'), 'SUBMIT_REPORT', NULL, 'CREW_LEADER');
SELECT pg_temp.expect_error('D19. Gửi báo cáo cấp tổ khi Công việc chưa Đạt (RL-09)',
       $q$INSERT INTO crew_report (task_id, summary, submitted_by) VALUES (task_of('K2-001'), 'Tóm tắt', acc('0900000011'))$q$, 'RL-09');
SELECT act(acc('0900000002'), 'CLOSE_PROJECT', 'Hết dự án', 'PROJECT_MANAGER');
SELECT pg_temp.expect_error('D20. Kết thúc dự án còn Công việc mở (FR-09)',
       $q$UPDATE project SET status = 'CLOSED' WHERE code = 'NXA'$q$, 'FR-09');
SELECT act(acc('0900000011'), 'PROGRESS', NULL, 'CREW_LEADER');
SELECT pg_temp.expect_error('D21. Cập nhật tiến độ khi Công việc chưa Đang thực hiện (FR-26)',
       $q$INSERT INTO progress_update (task_id, step, recorded_by, recorded_at) VALUES (task_of('K2-001'), 'P25', acc('0900000011'), now())$q$,
       'FR-26');
SELECT act(acc('0900000011'), 'REVIEW_REQUEST', NULL, 'CREW_LEADER');
SELECT pg_temp.expect_error('D22. Hai yêu cầu xem xét cùng chờ xét (FR-20)',
       $q$INSERT INTO review_request (task_id, assignment_id, requested_by, reason_code) VALUES (task_of('K2-001'), active_assignment('K2-001'), acc('0900000011'), 'OVERLOADED');
          INSERT INTO review_request (task_id, assignment_id, requested_by, reason_code) VALUES (task_of('K2-001'), active_assignment('K2-001'), acc('0900000011'), 'SHORT_STAFFED')$q$,
       'uq_review_pending');
SELECT act(acc('0900000013'), 'REQUEST_EXCEPTION', NULL, 'CREW_LEADER');
SELECT pg_temp.expect_error('D23. Ngoại lệ chứa Công việc không phải việc tiền nhiệm (FR-24)',
       $q$INSERT INTO start_exception (task_id, assignment_id, requested_by, reason, risk, mitigation)
          VALUES (task_of('K1-002'), active_assignment('K1-002'), acc('0900000013'), 'Thử', 'Thử', 'Thử');
          INSERT INTO start_exception_item (exception_id, predecessor_task_id)
          SELECT max(ex.id), task_of('K2-001') FROM start_exception ex WHERE ex.task_id = task_of('K1-002')$q$,
       'không phải việc tiền nhiệm');
SELECT act(acc('0900000005'), 'SUBMIT', NULL, 'QC');
SELECT pg_temp.expect_error('D24. Gửi danh mục không có mốc kiểm sau thi công (FR-14)',
       $q$INSERT INTO catalog_version (work_type_id, version_no, drafted_by)
          SELECT id, 1, acc('0900000005') FROM work_type WHERE code = 'LCV-01';
          UPDATE catalog_version SET status = 'PENDING' WHERE work_type_id = (SELECT id FROM work_type WHERE code = 'LCV-01')$q$, 'FR-14');
SELECT act(acc('0900000003'), 'CREATE', NULL, 'COORDINATOR');
SELECT pg_temp.expect_error('D25. Lập Công việc với Loại công việc chưa có danh mục Hiệu lực (RL-06)',
       $q$INSERT INTO catalog_version (work_type_id, version_no, drafted_by)
          SELECT id, 1, acc('0900000005') FROM work_type WHERE code = 'LCV-08';
          INSERT INTO task (project_id, area_id, work_type_id, catalog_version_id, code, name, planned_start_date, due_date, created_by)
          SELECT a.project_id, a.id, w.id, cv.id, 'TT-T1', 'Trát tường tầng 1', DATE '2026-11-20', DATE '2026-11-25', acc('0900000003')
            FROM area a JOIN work_type w ON w.code = 'LCV-08' JOIN catalog_version cv ON cv.work_type_id = w.id WHERE a.code = 'T1'$q$,
       'RL-06');
SELECT pg_temp.expect_error('D26. Công việc gắn khu vực không thuộc dự án của nó (khóa ngoại kép)',
       $q$INSERT INTO task (project_id, area_id, work_type_id, catalog_version_id, code, name, planned_start_date, due_date, created_by)
          SELECT 999, a.id, w.id, cv.id, 'X', 'X', DATE '2026-11-20', DATE '2026-11-25', acc('0900000003')
            FROM area a, work_type w JOIN catalog_version cv ON cv.work_type_id = w.id AND cv.status = 'EFFECTIVE'
           WHERE a.code = 'K1' AND w.code = 'LCV-02'$q$, 'fk_task_');
COMMIT;

-- Vòng chờ nhau (FR-17): T2-001 chờ K2-001, rồi khai K2-001 chờ T2-001
BEGIN;
SELECT act(acc('0900000004'), 'ADD_PREDECESSOR', NULL, 'COORDINATOR');
INSERT INTO task_predecessor (task_id, predecessor_id, project_id, created_by)
SELECT task_of('T2-001'), task_of('K2-001'), project_id, acc('0900000004') FROM task WHERE code = 'T2-001';
SELECT pg_temp.expect_error('D27. Khai báo việc tiền nhiệm tạo vòng chờ nhau bị từ chối, hiển thị vòng (FR-17)',
       $q$INSERT INTO task_predecessor (task_id, predecessor_id, project_id, created_by)
          SELECT task_of('K2-001'), task_of('T2-001'), project_id, acc('0900000003') FROM task WHERE code = 'K2-001'$q$, 'vòng chờ nhau');
DELETE FROM task_predecessor WHERE task_id = task_of('T2-001');
COMMIT;

-- Xóa Công việc Chưa phân tổ chưa từng giao thì được (FR-16)
BEGIN;
SELECT act(acc('0900000004'), 'DELETE_TASK', NULL, 'COORDINATOR');
DELETE FROM task WHERE code = 'T2-001';
COMMIT;
SELECT pg_temp.check_eq('E1. Xóa được Công việc Chưa phân tổ chưa từng giao (FR-16)',
       (SELECT count(*)::text FROM task WHERE code = 'T2-001'), '0');

RESET ROLE;
SELECT pg_temp.expect_error('D28. Vai trò ứng dụng sửa lần kiểm (NFR-16, quyền mức cơ sở dữ liệu)',
       $q$SET LOCAL ROLE vinacon_app; UPDATE inspection SET remark = 'sửa' WHERE id = (SELECT min(id) FROM inspection)$q$,
       'permission denied');
SELECT pg_temp.expect_error('D29. Vai trò ứng dụng xóa sạch nhật ký truy vết (FR-52)',
       $q$SET LOCAL ROLE vinacon_app; TRUNCATE audit_log$q$, 'permission denied');
SELECT pg_temp.expect_error('D30. Vai trò chỉ đọc thêm dữ liệu (NFR-14)',
       $q$SET LOCAL ROLE vinacon_readonly; INSERT INTO trade (name) VALUES ('Thử')$q$, 'permission denied');
SELECT pg_temp.check_eq('D31. Vai trò ứng dụng được cấp quyền xóa nghề qua lệnh có kiểm tra (FR-05)',
       has_table_privilege('vinacon_app', 'vinacon.trade', 'DELETE')::text, 'true');
SET ROLE vinacon_app;

-- =====================================================================
-- E. TRUY VẤN BÁO CÁO
-- =====================================================================
SELECT pg_temp.check_eq('E2. Tỷ lệ Đạt ở lần kiểm đầu theo Tổ (FR-46)',
       (SELECT string_agg(c.code || ': ' || count_pass || '/' || cnt, ', ' ORDER BY c.code)
          FROM (SELECT crew_id, count(*) FILTER (WHERE conclusion = 'PASS') AS count_pass, count(*) AS cnt
                  FROM v_first_inspection GROUP BY crew_id) x JOIN crew c ON c.id = x.crew_id),
       'TBT-01: 0/1, TCT-01: 0/1');
SELECT pg_temp.check_eq('E3. Nhật ký truy vết đủ người, vai trò cho mọi chuyển trạng thái (FR-52)',
       (SELECT count(*)::text FROM task_status_history h WHERE NOT EXISTS
          (SELECT 1 FROM audit_log l WHERE l.object_type = 'task' AND l.object_id = h.task_id::text
             AND l.new_values ->> 'status' = h.to_status AND l.actor_id IS NOT NULL AND l.actor_role IS NOT NULL)),
       '0');
SELECT pg_temp.check_eq('E4. Nhật ký truy vết không chứa mật khẩu (FR-03)',
       (SELECT count(*)::text FROM audit_log WHERE coalesce(old_values, '{}') ? 'password_hash' OR coalesce(new_values, '{}') ? 'password_hash'),
       '0');
SELECT pg_temp.check_eq('E5. PPC tuần có hạn của K1-001: đúng hạn khi báo trước hạn hiệu lực (FR-45)',
       (SELECT planned || '/' || done_on_time || ' = ' || ppc_percent FROM ppc((SELECT id FROM project WHERE code = 'NXA'), date '2026-10-12')),
       -- dữ liệu thử ghi theo ngày chạy: báo Thi công xong sau hạn 16/10/2026 thì không đúng hạn
       CASE WHEN vn_today() <= DATE '2026-10-16' THEN '1/1 = 100.0' ELSE '1/0 = 0.0' END);
SELECT pg_temp.check_eq('E6. PPC tuần có hạn: hai Công việc đang mở tính, Công việc Đã hủy không tính (FR-45)',
       (SELECT planned || '/' || done_on_time || ' = ' || ppc_percent FROM ppc((SELECT id FROM project WHERE code = 'NXA'), date '2026-10-19')),
       '2/0 = 0.0');

\echo
\echo '==================== KẾT QUẢ KIỂM CHỨNG ===================='
SELECT label AS "Tình huống", outcome AS "Kết quả", left(detail, 110) AS "Chi tiết" FROM test_result ORDER BY no;
SELECT outcome AS "Kết quả", count(*) AS "Số tình huống" FROM test_result GROUP BY outcome;
