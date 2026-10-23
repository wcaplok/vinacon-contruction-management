-- =====================================================================
-- 002 – SỬA CƠ SỞ DỮ LIỆU TRƯỚC KHI LẬP TRÌNH
-- Chạy sau 001_schema.sql. Căn cứ: Đặc tả giao diện mục 10.3 và nhóm D của bốn tệp
-- "Đối chiếu Bước 0" (mã PH-xx, D-x ghi ở từng mục).
-- Mục ghi "Cần xác thực khi khảo sát thực tế" chọn phương án đơn giản nhất, giữ nhãn đó.
-- =====================================================================
SET search_path TO vinacon;

-- ---------------------------------------------------------------------
-- M00. Hàm đặt ngữ cảnh thao tác cho giao dịch (máy chủ ứng dụng gọi đầu mỗi lệnh)
--      Thay cho act() của seed.sql; dùng SET LOCAL nên chỉ sống trong giao dịch.
-- ---------------------------------------------------------------------
CREATE FUNCTION set_app_context(p_actor bigint, p_role text, p_action text,
                                p_reason text DEFAULT NULL, p_device_time timestamptz DEFAULT NULL,
                                p_client_uuid uuid DEFAULT NULL) RETURNS void
LANGUAGE sql AS $$
    SELECT set_config('app.actor_id', coalesce(p_actor::text, ''), true),
           set_config('app.actor_role', coalesce(p_role, ''), true),
           set_config('app.action', coalesce(p_action, ''), true),
           set_config('app.reason', coalesce(p_reason, ''), true),
           set_config('app.device_time', coalesce(p_device_time::text, ''), true),
           set_config('app.client_uuid', coalesce(p_client_uuid::text, ''), true),
           set_config('app.inspection_id', '', true);
$$;

-- Đổi mã thao tác giữa giao dịch (một lệnh gồm nhiều bước, ví dụ Thu hồi rồi Giao Tổ mới)
CREATE FUNCTION set_app_action(p_action text, p_reason text DEFAULT NULL, p_inspection_id bigint DEFAULT NULL)
RETURNS void LANGUAGE sql AS $$
    SELECT set_config('app.action', coalesce(p_action, ''), true),
           set_config('app.reason', coalesce(p_reason, ''), true),
           set_config('app.inspection_id', coalesce(p_inspection_id::text, ''), true);
$$;

-- ---------------------------------------------------------------------
-- M01 (PH-29). Tạo dự án thì tự tạo bộ ngưỡng mặc định (FR-15 (2))
-- ---------------------------------------------------------------------
CREATE FUNCTION fn_project_threshold_default() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO project_threshold (project_id) VALUES (NEW.id) ON CONFLICT (project_id) DO NOTHING;
    RETURN NULL;
END $$;
CREATE TRIGGER trg_project_threshold_default AFTER INSERT ON project
    FOR EACH ROW EXECUTE FUNCTION fn_project_threshold_default();

-- ---------------------------------------------------------------------
-- M02 (PH-31). Lý do bắt buộc theo trạng thái đích: Tạm dừng, Đã kết thúc, và mở lại từ Đã kết thúc (FR-09)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_project_status() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE v_open_tasks int; v_open_issues int;
BEGIN
    IF NEW.status = OLD.status THEN RETURN NEW; END IF;
    IF NOT ((OLD.status, NEW.status) IN (('PREPARING', 'ACTIVE'), ('ACTIVE', 'SUSPENDED'), ('SUSPENDED', 'ACTIVE'),
                                         ('ACTIVE', 'CLOSED'), ('SUSPENDED', 'CLOSED'), ('CLOSED', 'ACTIVE'))) THEN
        PERFORM fail('FR-09', format('Không chuyển dự án từ %s sang %s', OLD.status, NEW.status));
    END IF;
    IF (NEW.status IN ('SUSPENDED', 'CLOSED') OR OLD.status = 'CLOSED') AND app_setting('app.reason') IS NULL THEN
        PERFORM fail('FR-09', 'Tạm dừng, kết thúc, mở lại dự án phải có lý do');
    END IF;
    IF NEW.status = 'ACTIVE' AND NOT EXISTS (
            SELECT 1 FROM project_member m JOIN account a ON a.id = m.account_id
             WHERE m.project_id = NEW.id AND m.role = 'QC' AND m.valid_to IS NULL AND a.status = 'ACTIVE') THEN
        PERFORM fail('FR-09', 'Dự án chưa có QC hiệu lực');
    END IF;
    IF NEW.status = 'CLOSED' THEN
        SELECT count(*) INTO v_open_tasks FROM task WHERE project_id = NEW.id AND status NOT IN ('COMPLETED', 'CANCELLED');
        SELECT count(*) INTO v_open_issues FROM issue i JOIN task t ON t.id = i.task_id
         WHERE t.project_id = NEW.id AND i.status <> 'CLOSED';
        IF v_open_tasks + v_open_issues > 0 THEN
            PERFORM fail('FR-09', format('Còn %s Công việc mở và %s vướng mắc chưa đóng', v_open_tasks, v_open_issues));
        END IF;
    END IF;
    RETURN NEW;
END $$;

-- ---------------------------------------------------------------------
-- M03 (PH-32). Dự án phải có Quản lý dự án ngay khi tạo (DATA-07; FR-09 (1)); kiểm cuối giao dịch
-- ---------------------------------------------------------------------
CREATE FUNCTION fn_project_has_manager() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM project_member WHERE project_id = NEW.id AND role = 'PROJECT_MANAGER' AND valid_to IS NULL) THEN
        PERFORM fail('FR-09', 'Tạo dự án phải chỉ định Quản lý dự án');
    END IF;
    RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER trg_project_has_manager AFTER INSERT ON project
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fn_project_has_manager();

-- ---------------------------------------------------------------------
-- M04 (PH-34). Kích hoạt lại Tổ: Tổ trưởng hiện tại phải là tài khoản Hoạt động (FR-05 (4))
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_crew_status() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE v_open int;
BEGIN
    IF NEW.status = 'INACTIVE' AND OLD.status = 'ACTIVE' THEN
        SELECT count(*) INTO v_open FROM crew_assignment a JOIN task t ON t.id = a.task_id
         WHERE a.crew_id = NEW.id AND a.revoked_at IS NULL AND t.status NOT IN ('COMPLETED', 'CANCELLED');
        IF v_open > 0 THEN
            PERFORM fail('FR-05', format('Tổ còn %s Công việc chưa Hoàn tất hoặc Đã hủy', v_open));
        END IF;
    END IF;
    IF NEW.status = 'ACTIVE' AND OLD.status = 'INACTIVE' AND NOT EXISTS (
            SELECT 1 FROM crew_member m JOIN account a ON a.id = m.account_id
             WHERE m.crew_id = NEW.id AND m.role = 'LEADER' AND m.valid_to IS NULL AND a.status = 'ACTIVE') THEN
        PERFORM fail('FR-05', 'Tổ trưởng hiện tại không còn là tài khoản Hoạt động; đổi Tổ trưởng trước');
    END IF;
    RETURN NEW;
END $$;

-- ---------------------------------------------------------------------
-- M05 (PH-35). Ngày mặc định theo giờ Việt Nam (NFR-10)
--      Đổi Tổ trưởng trong ngày: dòng cũ và dòng mới cùng ngày (FR-07 (2) "cùng thời điểm").
--      Cách xem thành phần Tổ của đúng ngày đổi: Cần xác thực khi khảo sát thực tế.
-- ---------------------------------------------------------------------
ALTER TABLE crew_member ALTER COLUMN valid_from SET DEFAULT vn_today();
ALTER TABLE project_crew ALTER COLUMN joined_on SET DEFAULT vn_today();

-- ---------------------------------------------------------------------
-- M06 (PH-36). Công việc còn mở của Tổ theo dự án (FR-05 (3)) và trong một dự án (FR-12 (3))
-- ---------------------------------------------------------------------
CREATE FUNCTION crew_open_tasks(p_crew bigint)
RETURNS TABLE (project_id bigint, project_code text, project_name text, open_count int)
LANGUAGE sql STABLE AS $$
    SELECT p.id, p.code, p.name, count(*)::int
      FROM crew_assignment a JOIN task t ON t.id = a.task_id JOIN project p ON p.id = t.project_id
     WHERE a.crew_id = p_crew AND a.revoked_at IS NULL AND t.status NOT IN ('COMPLETED', 'CANCELLED')
     GROUP BY p.id, p.code, p.name ORDER BY p.code
$$;

CREATE FUNCTION project_crew_open_tasks(p_project bigint, p_crew bigint)
RETURNS TABLE (task_id bigint, task_code text, task_name text, status text, suspended_from text)
LANGUAGE sql STABLE AS $$
    SELECT t.id, t.code, t.name, t.status,
           CASE WHEN t.status = 'SUSPENDED' THEN
                (SELECT h.from_status FROM task_status_history h WHERE h.task_id = t.id AND h.action = 'SUSPEND'
                  ORDER BY h.id DESC LIMIT 1) END
      FROM crew_assignment a JOIN task t ON t.id = a.task_id
     WHERE a.crew_id = p_crew AND t.project_id = p_project AND a.revoked_at IS NULL
       AND t.status NOT IN ('COMPLETED', 'CANCELLED')
     ORDER BY t.code
$$;

-- ---------------------------------------------------------------------
-- M07 (GD-15, D6 QT05-09). Mã Công việc do hệ thống cấp: <mã khu vực>-<số ba chữ số> (K1-001)
--      Chỉ cấp khi code để trống (NOT NULL được kiểm sau trigger BEFORE); khóa theo dự án để không cấp trùng số.
-- ---------------------------------------------------------------------
CREATE FUNCTION fn_task_code() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE v_area text; v_next int;
BEGIN
    IF NEW.code IS NOT NULL THEN RETURN NEW; END IF;
    PERFORM pg_advisory_xact_lock(NEW.project_id);
    SELECT code INTO v_area FROM area WHERE id = NEW.area_id;
    SELECT coalesce(max(substring(t.code FROM '^' || v_area || '-([0-9]+)$')::int), 0) + 1 INTO v_next
      FROM task t WHERE t.project_id = NEW.project_id AND t.code ~ ('^' || v_area || '-[0-9]+$');
    NEW.code := v_area || '-' || lpad(v_next::text, 3, '0');
    RETURN NEW;
END $$;
-- tên trigger xếp trước trg_task_status_before nên chạy trước
CREATE TRIGGER trg_task_code BEFORE INSERT ON task FOR EACH ROW EXECUTE FUNCTION fn_task_code();

-- ---------------------------------------------------------------------
-- M08. Chuyển trạng thái Công việc (thay bản ở 001), bổ sung:
--   PH-37, D1 QT05-09: không lập Công việc ở hạng mục, khu vực, Loại công việc Ngừng dùng (FR-10, FR-13)
--   D4 QT05-09, D3 QT10-14: đổi lịch, hạn, nội dung của Công việc đã từng giao phải có lý do (FR-34)
--   D4 QT10-14: Công việc Hoàn tất, Đã hủy không đổi cả tên, đơn vị
--   D5 QT10-14: Mở lại cần dự án chưa kết thúc và khu vực còn Điều phối viên (FR-43 (4), (5))
--   D7 QT10-14: Kiểm Không đạt từ Đạt, Đã báo cáo cấp tổ chỉ do lần kiểm bổ sung (3.6.1 dòng 9)
--   Rút lại Thi công xong bỏ qua dòng Tiếp tục khi tìm lần báo gần nhất (FR-28 (2), rà soát 18/10/2026)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_task_status_before() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    v_action  text := app_setting('app.action');
    v_rule    task_transition_rule%ROWTYPE;
    v_last    task_status_history%ROWTYPE;
    v_list    text;
    v_project text;
BEGIN
    SELECT status INTO v_project FROM project WHERE id = NEW.project_id;

    IF TG_OP = 'INSERT' THEN
        IF NEW.status <> 'UNASSIGNED' THEN PERFORM fail('3.6.1', 'Công việc mới phải ở Chưa phân tổ'); END IF;
        IF v_project <> 'ACTIVE' THEN PERFORM fail('FR-16', 'Chỉ lập Công việc trong dự án Đang thực hiện'); END IF;
        IF NOT EXISTS (SELECT 1 FROM catalog_version WHERE id = NEW.catalog_version_id AND status = 'EFFECTIVE') THEN
            PERFORM fail('RL-06', 'Công việc phải gắn phiên bản danh mục đang Hiệu lực');
        END IF;
        IF EXISTS (SELECT 1 FROM area a JOIN project_section s ON s.id = a.section_id
                    WHERE a.id = NEW.area_id AND NOT (a.is_active AND s.is_active)) THEN
            PERFORM fail('FR-10', 'Hạng mục hoặc khu vực đã ngừng dùng');
        END IF;
        IF EXISTS (SELECT 1 FROM work_type WHERE id = NEW.work_type_id AND NOT is_active) THEN
            PERFORM fail('FR-13', 'Loại công việc đã ngừng dùng');
        END IF;
        RETURN NEW;
    END IF;

    IF (NEW.project_id, NEW.area_id, NEW.work_type_id, NEW.catalog_version_id)
       IS DISTINCT FROM (OLD.project_id, OLD.area_id, OLD.work_type_id, OLD.catalog_version_id)
       AND EXISTS (SELECT 1 FROM crew_assignment WHERE task_id = OLD.id) THEN
        PERFORM fail('FR-34', 'Không đổi khu vực, Loại công việc sau khi đã giao; cần đổi thì hủy và lập Công việc mới');
    END IF;
    IF (NEW.name, NEW.planned_start_date, NEW.due_date, NEW.description, NEW.planned_quantity, NEW.unit,
        NEW.technical_requirements, NEW.reference_documents)
       IS DISTINCT FROM (OLD.name, OLD.planned_start_date, OLD.due_date, OLD.description, OLD.planned_quantity, OLD.unit,
                         OLD.technical_requirements, OLD.reference_documents) THEN
        IF OLD.status IN ('COMPLETED', 'CANCELLED') THEN
            PERFORM fail('FR-34', 'Không điều chỉnh Công việc đã Hoàn tất hoặc Đã hủy');
        END IF;
        IF EXISTS (SELECT 1 FROM crew_assignment WHERE task_id = OLD.id) AND app_setting('app.reason') IS NULL THEN
            PERFORM fail('FR-34', 'Đổi lịch, hạn, nội dung của Công việc đã giao phải có lý do');
        END IF;
    END IF;
    IF NEW.status = OLD.status THEN RETURN NEW; END IF;

    IF v_action IS NULL THEN PERFORM fail('3.6.1', 'Thiếu mã thao tác (app.action) khi đổi trạng thái'); END IF;
    SELECT * INTO v_rule FROM task_transition_rule
     WHERE from_status = OLD.status AND action = v_action AND to_status = NEW.status;
    IF NOT FOUND THEN
        PERFORM fail('3.6.1', format('Chuyển trạng thái không hợp lệ: %s –[%s]→ %s', OLD.status, v_action, NEW.status));
    END IF;
    IF v_action IN ('REVOKE', 'REOPEN', 'SUSPEND', 'CANCEL', 'REQUEST_REVISION') AND app_setting('app.reason') IS NULL THEN
        PERFORM fail('RL-14', format('Thao tác %s phải có lý do', v_action));
    END IF;

    CASE v_action
    WHEN 'ASSIGN' THEN
        IF v_project <> 'ACTIVE' THEN PERFORM fail('FR-18', 'Chỉ giao Công việc trong dự án Đang thực hiện'); END IF;
        IF NOT EXISTS (SELECT 1 FROM crew_assignment WHERE task_id = NEW.id AND revoked_at IS NULL) THEN
            PERFORM fail('RL-01', 'Chưa có phân công Tổ hiệu lực');
        END IF;
    WHEN 'ACCEPT' THEN
        IF NOT EXISTS (SELECT 1 FROM crew_assignment WHERE task_id = NEW.id AND revoked_at IS NULL AND accepted_at IS NOT NULL) THEN
            PERFORM fail('FR-19', 'Phân công chưa ghi người và thời điểm tiếp nhận');
        END IF;
    WHEN 'REVOKE' THEN
        IF EXISTS (SELECT 1 FROM crew_assignment WHERE task_id = NEW.id AND revoked_at IS NULL) THEN
            PERFORM fail('FR-21', 'Phân công hiện tại chưa được ghi thu hồi');
        END IF;
    WHEN 'START' THEN
        SELECT string_agg(kind || ': ' || description, '; ') INTO v_list FROM start_blockers(NEW.id);
        IF v_list IS NOT NULL THEN PERFORM fail('FR-25', 'Chưa đủ điều kiện bắt đầu – ' || v_list); END IF;
    WHEN 'INSPECT_PASS' THEN
        SELECT string_agg(description, '; ') INTO v_list FROM pass_blockers(NEW.id);
        IF v_list IS NOT NULL THEN PERFORM fail('RL-07', 'Còn mốc sau thi công chưa Đạt hoặc đang chờ kiểm – ' || v_list); END IF;
    WHEN 'INSPECT_FAIL' THEN
        IF OLD.status IN ('PASSED', 'CREW_REPORTED') AND NOT EXISTS (
                SELECT 1 FROM inspection i JOIN inspection_request r ON r.id = i.request_id
                 WHERE i.id = app_setting('app.inspection_id')::bigint AND r.is_supplementary) THEN
            PERFORM fail('3.6.1', 'Từ Đạt hoặc Đã báo cáo cấp tổ chỉ chuyển Yêu cầu làm lại khi lần kiểm bổ sung Không đạt');
        END IF;
    WHEN 'CONFIRM_COMPLETE' THEN
        SELECT string_agg(kind || ': ' || description, '; ') INTO v_list FROM complete_blockers(NEW.id, app_actor());
        IF v_list IS NOT NULL THEN PERFORM fail('RL-17', 'Chưa xác nhận Hoàn tất được – ' || v_list); END IF;
    WHEN 'REOPEN' THEN
        IF v_project = 'CLOSED' THEN PERFORM fail('FR-43', 'Dự án Đã kết thúc; mở lại dự án trước'); END IF;
        IF NOT EXISTS (SELECT 1 FROM area_assignment aa JOIN project_member m ON m.id = aa.member_id
                         JOIN account ac ON ac.id = m.account_id
                        WHERE aa.area_id = NEW.area_id AND aa.valid_to IS NULL AND m.valid_to IS NULL
                          AND m.role = 'COORDINATOR' AND ac.status = 'ACTIVE') THEN
            PERFORM fail('FR-43', 'Khu vực của Công việc không còn Điều phối viên phụ trách');
        END IF;
    WHEN 'WITHDRAW_DONE' THEN
        -- lần vào Thi công xong gần nhất do báo, khắc phục hoặc mở lại; bỏ qua dòng Tiếp tục sau Tạm dừng (FR-28 (2))
        SELECT * INTO v_last FROM task_status_history
         WHERE task_id = NEW.id AND to_status = 'CONSTRUCTION_DONE' AND action IN ('REPORT_DONE', 'REPORT_FIXED', 'REOPEN')
         ORDER BY id DESC LIMIT 1;
        IF v_last.action = 'REOPEN' THEN
            PERFORM fail('FR-28', 'Không rút lại Thi công xong do Quản lý dự án mở lại');
        END IF;
        IF NEW.status <> v_last.from_status THEN
            PERFORM fail('FR-28', format('Rút lại phải về trạng thái trước khi báo (%s)', v_last.from_status));
        END IF;
        IF EXISTS (SELECT 1 FROM inspection WHERE task_id = NEW.id AND received_at > v_last.changed_at) THEN
            PERFORM fail('FR-28', 'QC đã ghi lần kiểm sau lần báo Thi công xong');
        END IF;
    WHEN 'RESUME' THEN
        SELECT * INTO v_last FROM task_status_history
         WHERE task_id = NEW.id AND action = 'SUSPEND' ORDER BY id DESC LIMIT 1;
        IF NEW.status <> v_last.from_status THEN
            PERFORM fail('FR-35', format('Tiếp tục phải về trạng thái trước khi dừng (%s)', v_last.from_status));
        END IF;
        -- RL-15: số ngày dừng cộng vào hạn hiệu lực
        NEW.suspended_days := OLD.suspended_days
                              + greatest(0, vn_today() - (v_last.changed_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date);
    ELSE
        NULL;
    END CASE;
    RETURN NEW;
END $$;

-- ---------------------------------------------------------------------
-- M09 (D2 QT05-09). Tổ trưởng rà checklist chỉ khi Công việc Đã tiếp nhận (FR-22).
--      Hệ thống vẫn ghi được khi thu hồi (đưa về Chưa đạt) và khi duyệt ngoại lệ (Được miễn).
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_checklist_result() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF app_setting('app.action') = 'CHECKLIST'
       AND NOT EXISTS (SELECT 1 FROM task WHERE id = NEW.task_id AND status = 'ACCEPTED') THEN
        PERFORM fail('FR-22', 'Chỉ rà điều kiện khi Công việc Đã tiếp nhận');
    END IF;
    IF NEW.waived_by_exception_id IS NOT NULL
       AND NEW.waived_by_exception_id IS DISTINCT FROM (CASE WHEN TG_OP = 'UPDATE' THEN OLD.waived_by_exception_id END) THEN
        IF NOT EXISTS (SELECT 1 FROM start_exception ex JOIN start_exception_item ei ON ei.exception_id = ex.id
                        WHERE ex.id = NEW.waived_by_exception_id AND ex.task_id = NEW.task_id AND ex.status = 'APPROVED'
                          AND ei.checklist_item_id = NEW.checklist_item_id) THEN
            PERFORM fail('FR-24', 'Mục chỉ được ghi Được miễn theo ngoại lệ Đã duyệt có chứa mục đó');
        END IF;
    END IF;
    RETURN NEW;
END $$;

-- ---------------------------------------------------------------------
-- M10 (D4 QT05-09). Xét yêu cầu xem xét phải có phản hồi (FR-21 (6), RL-14)
-- ---------------------------------------------------------------------
ALTER TABLE review_request ADD CONSTRAINT ck_rr_response
    CHECK (status <> 'DECIDED' OR btrim(coalesce(response, '')) <> '');

-- ---------------------------------------------------------------------
-- M11 (D5 QT05-09). Chỉ xin miễn mục bắt buộc chưa Đạt (FR-24 đầu vào)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_start_exception_item() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE v_task bigint; v_status text;
BEGIN
    SELECT task_id, status INTO v_task, v_status FROM start_exception WHERE id = NEW.exception_id;
    IF v_status <> 'PENDING' THEN PERFORM fail('FR-24', 'Chỉ thêm điều kiện khi ngoại lệ đang Chờ duyệt'); END IF;
    IF NEW.checklist_item_id IS NOT NULL THEN
        IF NOT EXISTS (SELECT 1 FROM task t JOIN checklist_item ci ON ci.version_id = t.catalog_version_id
                        WHERE t.id = v_task AND ci.id = NEW.checklist_item_id) THEN
            PERFORM fail('FR-24', 'Mục checklist không thuộc danh mục của Công việc');
        END IF;
        IF EXISTS (SELECT 1 FROM checklist_item WHERE id = NEW.checklist_item_id AND item_group = 'SAFETY' AND is_mandatory) THEN
            PERFORM fail('RL-08', 'Mục bắt buộc nhóm an toàn không được miễn');
        END IF;
        IF EXISTS (SELECT 1 FROM checklist_item WHERE id = NEW.checklist_item_id AND NOT is_mandatory) THEN
            PERFORM fail('FR-24', 'Chỉ xin miễn mục bắt buộc');
        END IF;
        IF EXISTS (SELECT 1 FROM checklist_result WHERE task_id = v_task AND checklist_item_id = NEW.checklist_item_id
                     AND result = 'PASS') THEN
            PERFORM fail('FR-24', 'Mục đã Đạt, không cần xin miễn');
        END IF;
    ELSE
        IF NOT EXISTS (SELECT 1 FROM task_predecessor WHERE task_id = v_task AND predecessor_id = NEW.predecessor_task_id) THEN
            PERFORM fail('FR-24', 'Công việc được xin miễn không phải việc tiền nhiệm');
        END IF;
        IF NOT EXISTS (SELECT 1 FROM task WHERE id = NEW.predecessor_task_id
                         AND status IN ('CONSTRUCTION_DONE', 'PASSED', 'CREW_REPORTED')) THEN
            PERFORM fail('RL-07', 'Chỉ xin miễn việc tiền nhiệm đã Thi công xong, Đạt hoặc Đã báo cáo cấp tổ');
        END IF;
    END IF;
    RETURN NEW;
END $$;

-- ---------------------------------------------------------------------
-- M12 (D1 QT10-14; FR-53 (4)). Lần kiểm đến muộn vẫn lưu, ghi NOT_APPLIED.
--      Mỗi yêu cầu kiểm có tối đa một lần kiểm được áp dụng (APPLIED hoặc HELD).
--      Lần kiểm NOT_APPLIED không tính là kết quả mới nhất của mốc.
-- ---------------------------------------------------------------------
ALTER TABLE inspection DROP CONSTRAINT uq_insp_request;
CREATE UNIQUE INDEX uq_insp_request_applied ON inspection (request_id) WHERE apply_status <> 'NOT_APPLIED';

CREATE OR REPLACE FUNCTION fn_inspection_after() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM set_config('app.new_inspections', coalesce(app_setting('app.new_inspections'), '') || ',' || NEW.id || ',', true);
    IF NEW.apply_status <> 'NOT_APPLIED' THEN
        UPDATE inspection_request SET status = 'INSPECTED', closed_at = now()
         WHERE id = NEW.request_id AND status IN ('WAITING', 'ON_HOLD');
    END IF;
    RETURN NULL;
END $$;

-- Kết luận mới nhất của một mốc trong một Công việc (bỏ qua lần kiểm không áp dụng)
CREATE FUNCTION latest_conclusion(p_task bigint, p_point bigint) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT i.conclusion FROM inspection i
     WHERE i.task_id = p_task AND i.inspection_point_id = p_point AND i.apply_status <> 'NOT_APPLIED'
     ORDER BY i.recorded_at DESC, i.id DESC LIMIT 1
$$;

-- ---------------------------------------------------------------------
-- M13 (D6 QT10-14; FR-43 (3)). Ngoại lệ về việc tiền nhiệm hết tác dụng khi việc tiền nhiệm bị Mở lại.
--      Đồng thời dùng latest_conclusion (M12).
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION start_blockers(p_task bigint)
RETURNS TABLE (kind text, ref_id bigint, description text)
LANGUAGE sql STABLE AS $$
    WITH t AS (
        SELECT tk.id, tk.catalog_version_id, a.id AS assignment_id
          FROM task tk LEFT JOIN crew_assignment a ON a.task_id = tk.id AND a.revoked_at IS NULL
         WHERE tk.id = p_task
    )
    SELECT 'CHECKLIST', ci.id, ci.content
      FROM t JOIN checklist_item ci ON ci.version_id = t.catalog_version_id AND ci.is_mandatory
      LEFT JOIN checklist_result cr ON cr.task_id = t.id AND cr.checklist_item_id = ci.id
      LEFT JOIN start_exception ex ON ex.id = cr.waived_by_exception_id
                                  AND ex.status = 'APPROVED' AND ex.assignment_id = t.assignment_id
     WHERE coalesce(cr.result, 'NOT_PASS') <> 'PASS'
       AND (ex.id IS NULL OR ci.item_group = 'SAFETY')
    UNION ALL
    SELECT 'PREDECESSOR', p.id, p.code || ' ' || p.name
      FROM t JOIN task_predecessor tp ON tp.task_id = t.id
      JOIN task p ON p.id = tp.predecessor_id
     WHERE p.status <> 'COMPLETED'
       AND (p.status IN ('REWORK_REQUIRED', 'CANCELLED')
            OR NOT EXISTS (SELECT 1 FROM start_exception ex JOIN start_exception_item ei ON ei.exception_id = ex.id
                            WHERE ex.task_id = t.id AND ex.status = 'APPROVED' AND ex.assignment_id = t.assignment_id
                              AND ei.predecessor_task_id = p.id
                              AND NOT EXISTS (SELECT 1 FROM task_status_history h
                                               WHERE h.task_id = p.id AND h.action = 'REOPEN'
                                                 AND h.changed_at > ex.decided_at)))
    UNION ALL
    SELECT 'BEFORE_POINT', ip.id, ip.name
      FROM t JOIN inspection_point ip ON ip.version_id = t.catalog_version_id AND ip.timing = 'BEFORE'
     WHERE coalesce(latest_conclusion(t.id, ip.id), 'NONE') <> 'PASS'
$$;

CREATE OR REPLACE FUNCTION pass_blockers(p_task bigint)
RETURNS TABLE (kind text, ref_id bigint, description text)
LANGUAGE sql STABLE AS $$
    SELECT 'AFTER_POINT', ip.id, ip.name
      FROM task t JOIN inspection_point ip ON ip.version_id = t.catalog_version_id AND ip.timing = 'AFTER'
     WHERE t.id = p_task
       AND (coalesce(latest_conclusion(t.id, ip.id), 'NONE') <> 'PASS'
            OR EXISTS (SELECT 1 FROM inspection_request r WHERE r.task_id = t.id AND r.inspection_point_id = ip.id
                          AND r.status IN ('WAITING', 'ON_HOLD')))
$$;

CREATE OR REPLACE VIEW v_first_inspection AS
SELECT DISTINCT ON (i.task_id, i.inspection_point_id)
       i.task_id, i.inspection_point_id, t.project_id, t.work_type_id, i.crew_id, i.id AS inspection_id,
       i.conclusion, i.recorded_at
  FROM inspection i JOIN task t ON t.id = i.task_id
 WHERE i.apply_status <> 'NOT_APPLIED'
 ORDER BY i.task_id, i.inspection_point_id, i.recorded_at, i.id;

-- ---------------------------------------------------------------------
-- M14 (D7 QT10-14). Yêu cầu kiểm khớp trạng thái Công việc:
--      BEFORE khi Đã tiếp nhận; AFTER, REINSPECT khi Thi công xong; kiểm bổ sung khi Đã báo cáo cấp tổ
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_inspection_request() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE v_timing text; v_status text;
BEGIN
    SELECT timing INTO v_timing FROM inspection_point WHERE id = NEW.inspection_point_id;
    SELECT status INTO v_status FROM task WHERE id = NEW.task_id;
    IF (NEW.request_type = 'BEFORE') <> (v_timing = 'BEFORE') THEN
        PERFORM fail('FR-37', 'Loại yêu cầu kiểm không khớp thời điểm của mốc');
    END IF;
    IF NEW.request_type = 'BEFORE' THEN
        IF v_status <> 'ACCEPTED' THEN
            PERFORM fail('FR-23', 'Chỉ yêu cầu kiểm mốc trước thi công khi Công việc Đã tiếp nhận');
        END IF;
        IF latest_conclusion(NEW.task_id, NEW.inspection_point_id) = 'PASS' THEN
            PERFORM fail('FR-23', 'Mốc trước thi công đã Đạt');
        END IF;
    ELSIF NEW.is_supplementary THEN
        IF v_status <> 'CREW_REPORTED' THEN
            PERFORM fail('FR-42', 'Chỉ yêu cầu kiểm bổ sung khi Công việc Đã báo cáo cấp tổ');
        END IF;
    ELSIF v_status <> 'CONSTRUCTION_DONE' THEN
        PERFORM fail('FR-37', 'Mốc sau thi công chỉ vào hàng chờ khi Công việc Thi công xong');
    END IF;
    RETURN NEW;
END $$;

-- ---------------------------------------------------------------------
-- M15 (D3, D12 QT10-14). Chuyển cấp vướng mắc phải có lý do (FR-30 (2)); đếm số lần chuyển cấp (FR-47 (3)).
--      Đếm mọi lần đổi cấp, tay hay tự động: Cần xác thực khi khảo sát thực tế.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_issue() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.status <> 'NEW' THEN PERFORM fail('3.6.2', 'Vướng mắc mới phải ở trạng thái Mới'); END IF;
        IF NEW.level = 'CREW' AND NOT EXISTS (SELECT 1 FROM crew_assignment WHERE task_id = NEW.task_id AND revoked_at IS NULL) THEN
            PERFORM fail('FR-29', 'Công việc Chưa phân tổ không chọn được cấp Trong Tổ');
        END IF;
        NEW.handler_since := now();
        RETURN NEW;
    END IF;
    IF NEW.handler_id <> OLD.handler_id THEN NEW.handler_since := now(); END IF;
    IF NEW.level <> OLD.level THEN
        IF app_setting('app.reason') IS NULL THEN PERFORM fail('FR-30', 'Chuyển cấp vướng mắc phải có lý do'); END IF;
        IF NEW.level = 'CREW' AND NOT EXISTS (SELECT 1 FROM crew_assignment WHERE task_id = NEW.task_id AND revoked_at IS NULL) THEN
            PERFORM fail('FR-30', 'Công việc Chưa phân tổ không chuyển được về cấp Trong Tổ');
        END IF;
        NEW.escalation_count := OLD.escalation_count + 1;
    END IF;
    IF NEW.status = OLD.status THEN RETURN NEW; END IF;
    IF NOT ((OLD.status, NEW.status) IN (('NEW', 'IN_PROGRESS'), ('NEW', 'RESOLVED'), ('IN_PROGRESS', 'RESOLVED'),
                                         ('RESOLVED', 'CLOSED'), ('RESOLVED', 'IN_PROGRESS'))) THEN
        PERFORM fail('3.6.2', format('Chuyển trạng thái vướng mắc không hợp lệ: %s → %s', OLD.status, NEW.status));
    END IF;
    IF (OLD.status, NEW.status) = ('RESOLVED', 'IN_PROGRESS') AND app_setting('app.reason') IS NULL THEN
        PERFORM fail('FR-31', 'Chưa đồng ý cách giải quyết phải có lý do');
    END IF;
    CASE NEW.status
        WHEN 'IN_PROGRESS' THEN NEW.accepted_at := coalesce(OLD.accepted_at, now());
        WHEN 'RESOLVED'    THEN NEW.resolved_at := now();
        WHEN 'CLOSED'      THEN NEW.closed_at := now();
        ELSE NULL;
    END CASE;
    RETURN NEW;
END $$;

-- ---------------------------------------------------------------------
-- M16 (PH-33). Kết thúc vai trò Điều phối viên hoặc khu vực phụ trách không được để khu vực
--      đang có Công việc mở hoặc vướng mắc chưa đóng không còn ai phụ trách (FR-11 (3)).
--      Kết thúc vai trò thì kết thúc luôn các dòng khu vực phụ trách của vai trò đó.
-- ---------------------------------------------------------------------
CREATE FUNCTION area_left_uncovered(p_area bigint) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT NOT EXISTS (SELECT 1 FROM area_assignment aa JOIN project_member m ON m.id = aa.member_id
                         JOIN account ac ON ac.id = m.account_id
                        WHERE aa.area_id = p_area AND aa.valid_to IS NULL AND m.valid_to IS NULL
                          AND m.role = 'COORDINATOR' AND ac.status = 'ACTIVE')
       AND (EXISTS (SELECT 1 FROM task t WHERE t.area_id = p_area AND t.status NOT IN ('COMPLETED', 'CANCELLED'))
            OR EXISTS (SELECT 1 FROM issue i JOIN task t ON t.id = i.task_id WHERE t.area_id = p_area AND i.status <> 'CLOSED'))
$$;

CREATE FUNCTION fn_member_end() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.valid_to IS NOT NULL AND OLD.valid_to IS NULL AND NEW.role = 'COORDINATOR' THEN
        UPDATE area_assignment SET valid_to = NEW.valid_to WHERE member_id = NEW.id AND valid_to IS NULL;
    END IF;
    RETURN NULL;
END $$;
CREATE TRIGGER trg_member_end AFTER UPDATE OF valid_to ON project_member
    FOR EACH ROW EXECUTE FUNCTION fn_member_end();

CREATE FUNCTION fn_area_assignment_end() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE v_code text;
BEGIN
    IF NEW.valid_to IS NOT NULL AND OLD.valid_to IS NULL AND area_left_uncovered(NEW.area_id) THEN
        SELECT code INTO v_code FROM area WHERE id = NEW.area_id;
        PERFORM fail('FR-11', format('Khu vực %s còn Công việc mở hoặc vướng mắc chưa đóng; phân Điều phối viên khác trước', v_code));
    END IF;
    RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER trg_area_assignment_end AFTER UPDATE OF valid_to ON area_assignment
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fn_area_assignment_end();

-- ---------------------------------------------------------------------
-- M17 (PH-38). Mỗi Loại công việc tối đa một phiên bản Nháp hoặc Chờ ban hành.
--      Cần xác thực khi khảo sát thực tế.
-- ---------------------------------------------------------------------
CREATE UNIQUE INDEX uq_catalog_one_open ON catalog_version (work_type_id) WHERE status IN ('DRAFT', 'PENDING');

-- ---------------------------------------------------------------------
-- M18 (D8 QT10-14; FR-33 (4), FR-40, TP-08). Bảng theo dõi đủ cột lọc và cờ Cần chú ý
-- ---------------------------------------------------------------------
-- Số lần Không đạt liên tiếp gần nhất của mốc tệ nhất trong Công việc (FR-40 (1))
CREATE FUNCTION consecutive_fails(p_task bigint) RETURNS int
LANGUAGE sql STABLE AS $$
    SELECT coalesce(max(n), 0)::int FROM (
        SELECT i.inspection_point_id,
               count(*) FILTER (WHERE i.recorded_at > coalesce(
                   (SELECT max(p.recorded_at) FROM inspection p
                     WHERE p.task_id = p_task AND p.inspection_point_id = i.inspection_point_id
                       AND p.conclusion = 'PASS' AND p.apply_status <> 'NOT_APPLIED'), '-infinity')) AS n
          FROM inspection i
         WHERE i.task_id = p_task AND i.conclusion = 'FAIL' AND i.apply_status <> 'NOT_APPLIED'
         GROUP BY i.inspection_point_id) x
$$;

CREATE OR REPLACE VIEW v_task_tracking AS
SELECT t.id AS task_id, t.project_id, t.area_id, t.code, t.name, t.status, t.due_date, t.suspended_days,
       t.effective_due_date, c.code AS crew_code,
       (t.status IN ('UNASSIGNED', 'AWAITING_ACCEPTANCE', 'ACCEPTED', 'IN_PROGRESS')
        AND vn_today() > t.effective_due_date) AS is_overdue,
       (t.status IN ('UNASSIGNED', 'AWAITING_ACCEPTANCE', 'ACCEPTED', 'IN_PROGRESS')
        AND vn_today() BETWEEN t.effective_due_date - th.due_soon_days AND t.effective_due_date) AS is_due_soon,
       bi.open_blocking_issues, bi.oldest_blocking_days,
       -- cột bổ sung ở 002
       ar.section_id, t.work_type_id, a.crew_id, bi.oldest_blocking_content,
       (t.status = 'AWAITING_ACCEPTANCE'
        AND a.assigned_at < now() - make_interval(hours => th.acceptance_wait_hours)) AS acceptance_overdue,
       EXISTS (SELECT 1 FROM inspection_request r WHERE r.task_id = t.id AND r.status = 'WAITING'
                 AND r.queued_at < now() - make_interval(hours => th.inspection_wait_hours)) AS inspection_wait_overdue,
       (consecutive_fails(t.id) >= th.consecutive_fail_limit) AS consecutive_fail_reached
  FROM task t
  JOIN area ar ON ar.id = t.area_id
  JOIN project_threshold th ON th.project_id = t.project_id
  LEFT JOIN crew_assignment a ON a.task_id = t.id AND a.revoked_at IS NULL
  LEFT JOIN crew c ON c.id = a.crew_id
  LEFT JOIN LATERAL (
        SELECT count(*) AS open_blocking_issues,
               max(vn_today() - (i.recorded_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date) AS oldest_blocking_days,
               (array_agg(i.content ORDER BY i.recorded_at))[1] AS oldest_blocking_content
          FROM issue i WHERE i.task_id = t.id AND i.is_blocking AND i.status <> 'CLOSED') bi ON true;

-- ---------------------------------------------------------------------
-- M19 (10.3; FR-45). PPC lọc được theo khu vực, Tổ (Tổ đang hoặc lần cuối giữ Công việc), Loại công việc;
--      sửa lỗi cộng nhầm số ngày dừng cho Công việc chưa từng Tạm dừng
-- ---------------------------------------------------------------------
DROP FUNCTION ppc(bigint, date);
CREATE FUNCTION ppc(p_project bigint, p_week_start date,
                    p_area bigint DEFAULT NULL, p_crew bigint DEFAULT NULL, p_work_type bigint DEFAULT NULL)
RETURNS TABLE (planned int, done_on_time int, ppc_percent numeric)
LANGUAGE sql STABLE AS $$
    WITH wk AS (
        SELECT p_week_start AS d0, p_week_start + 6 AS d1,
               (p_week_start::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') AS ts0
    ), base AS (
        SELECT t.id,
               task_value_at(t.id, 'due_date', wk.ts0)::date
                 + task_value_at(t.id, 'suspended_days', wk.ts0)::int AS due_at_start,
               wk.d0, wk.d1
          FROM task t, wk
         WHERE t.project_id = p_project AND t.status <> 'CANCELLED'
           AND (p_area IS NULL OR t.area_id = p_area)
           AND (p_work_type IS NULL OR t.work_type_id = p_work_type)
           AND (p_crew IS NULL OR p_crew = (SELECT a.crew_id FROM crew_assignment a WHERE a.task_id = t.id
                                             ORDER BY a.assigned_at DESC, a.id DESC LIMIT 1))
    ), paused AS (
        -- sửa lỗi của 001: Công việc không có lần Tạm dừng nào thì số ngày dừng là 0
        SELECT b.id, coalesce(sum(greatest(0,
                   least(coalesce((h2.changed_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, vn_today()), b.d1 + 1)
                 - greatest((h.changed_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, b.d0))) FILTER (WHERE h.id IS NOT NULL), 0) AS days
          FROM base b
          LEFT JOIN task_status_history h ON h.task_id = b.id AND h.action = 'SUSPEND'
          LEFT JOIN LATERAL (SELECT x.changed_at FROM task_status_history x
                              WHERE x.task_id = b.id AND x.id > h.id AND x.from_status = 'SUSPENDED'
                              ORDER BY x.id LIMIT 1) h2 ON true
         GROUP BY b.id
    ), due AS (
        SELECT b.id, b.due_at_start + p.days::int AS due_used, b.d0, b.d1
          FROM base b JOIN paused p ON p.id = b.id
    ), done AS (
        SELECT DISTINCT ON (h.task_id) h.task_id, (coalesce(h.device_time, h.changed_at) AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS done_on
          FROM task_status_history h
         WHERE h.action = 'REPORT_DONE'
           AND NOT EXISTS (SELECT 1 FROM task_status_history w WHERE w.task_id = h.task_id AND w.id > h.id
                             AND w.action = 'WITHDRAW_DONE'
                             AND NOT EXISTS (SELECT 1 FROM task_status_history m WHERE m.task_id = h.task_id
                                               AND m.id > h.id AND m.id < w.id AND m.from_status = 'CONSTRUCTION_DONE'))
         ORDER BY h.task_id, h.id
    )
    SELECT count(*)::int,
           count(*) FILTER (WHERE dn.done_on <= d.due_used)::int,
           CASE WHEN count(*) = 0 THEN NULL
                ELSE round(100.0 * count(*) FILTER (WHERE dn.done_on <= d.due_used) / count(*), 1) END
      FROM due d LEFT JOIN done dn ON dn.task_id = d.id
     WHERE d.due_used BETWEEN d.d0 AND d.d1
$$;

-- ---------------------------------------------------------------------
-- Quyền cho các đối tượng mới
-- ---------------------------------------------------------------------
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA vinacon TO vinacon_app, vinacon_readonly;
GRANT SELECT ON ALL TABLES IN SCHEMA vinacon TO vinacon_readonly;
