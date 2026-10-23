-- =====================================================================
-- DỮ LIỆU MẪU – dự án chạy thử "Nhà xưởng sản xuất Khu A" (SRS mục 3.6.3)
-- Tên người, tổ chức là giả định.
-- =====================================================================
SET search_path TO vinacon;

-- Đặt người thao tác cho nhật ký truy vết của giao dịch hiện tại
CREATE OR REPLACE FUNCTION act(p_actor bigint, p_action text DEFAULT NULL, p_reason text DEFAULT NULL,
                               p_role text DEFAULT NULL) RETURNS void
LANGUAGE sql AS $$
    SELECT set_config('app.actor_id', coalesce(p_actor::text, ''), true),
           set_config('app.action', coalesce(p_action, ''), true),
           set_config('app.reason', coalesce(p_reason, ''), true),
           set_config('app.actor_role', coalesce(p_role, ''), true),
           set_config('app.inspection_id', '', true),
           set_config('app.device_time', '', true),
           set_config('app.client_uuid', '', true);
$$;

CREATE OR REPLACE FUNCTION acc(p_phone text) RETURNS bigint LANGUAGE sql STABLE AS
$$ SELECT id FROM account WHERE phone = p_phone $$;

BEGIN;
-- ---------------------------------------------------------------- tài khoản
INSERT INTO account (phone, full_name, email, job_title, is_admin, password_hash, must_change_password) VALUES
 ('0900000001', 'Lê Thị Hạnh',     'hanh.le@vinacon.example',  'Chuyên viên hành chính, CNTT', true,  crypt('Vinacon2026', gen_salt('bf')), false),
 ('0900000002', 'Trần Văn Quang',  'quang.tran@vinacon.example', 'Chỉ huy trưởng',            false, crypt('Vinacon2026', gen_salt('bf')), false),
 ('0900000003', 'Phạm Minh Đức',   'duc.pham@vinacon.example', 'Kỹ sư thi công',               false, crypt('Vinacon2026', gen_salt('bf')), false),
 ('0900000004', 'Hoàng Thu Trang', 'trang.hoang@vinacon.example', 'Kỹ sư thi công',            false, crypt('Vinacon2026', gen_salt('bf')), false),
 ('0900000005', 'Nguyễn Văn Bình', 'binh.nguyen@vinacon.example', 'Kỹ sư QA/QC',               false, crypt('Vinacon2026', gen_salt('bf')), false),
 ('0900000006', 'Đỗ Thị Lan',      'lan.do@vinacon.example',   'Kỹ sư QA/QC',                  false, crypt('Vinacon2026', gen_salt('bf')), false),
 ('0900000011', 'Vũ Văn Hùng',     NULL, 'Tổ trưởng cốt thép',  false, crypt('Vinacon2026', gen_salt('bf')), false),
 ('0900000012', 'Bùi Văn Tâm',     NULL, 'Tổ trưởng cốp pha',   false, crypt('Vinacon2026', gen_salt('bf')), false),
 ('0900000013', 'Đinh Văn Sơn',    NULL, 'Tổ trưởng bê tông',   false, crypt('Vinacon2026', gen_salt('bf')), false),
 ('0900000014', 'Mai Văn Lộc',     NULL, 'Tổ trưởng bê tông',   false, crypt('Vinacon2026', gen_salt('bf')), false),
 ('0900000015', 'Lý Văn Phúc',     NULL, 'Tổ trưởng nề',        false, crypt('Vinacon2026', gen_salt('bf')), false),
 ('0900000016', 'Tạ Văn Khánh',    NULL, 'Tổ trưởng đất và máy', false, crypt('Vinacon2026', gen_salt('bf')), false);

SELECT act(acc('0900000001'), 'SEED', NULL, 'ADMIN');

-- ---------------------------------------------------------------- nghề, Tổ, thành viên Tổ
INSERT INTO trade (name) VALUES ('Đất và máy'), ('Cốt thép'), ('Cốp pha'), ('Bê tông'), ('Nề');

INSERT INTO crew (code, name, trade_id)
SELECT v.code, v.name, t.id FROM (VALUES
  ('TCT-01', 'Tổ cốt thép 1', 'Cốt thép'), ('TCP-01', 'Tổ cốp pha 1', 'Cốp pha'),
  ('TBT-01', 'Tổ bê tông 1', 'Bê tông'),   ('TBT-02', 'Tổ bê tông 2', 'Bê tông'),
  ('TNE-01', 'Tổ nề 1', 'Nề'),             ('TDM-01', 'Tổ đất và máy 1', 'Đất và máy')) v(code, name, trade)
JOIN trade t ON t.name = v.trade;

INSERT INTO crew_member (crew_id, full_name, role, account_id, valid_from)
SELECT c.id, a.full_name, 'LEADER', a.id, DATE '2026-09-01'
  FROM (VALUES ('TCT-01', '0900000011'), ('TCP-01', '0900000012'), ('TBT-01', '0900000013'),
               ('TBT-02', '0900000014'), ('TNE-01', '0900000015'), ('TDM-01', '0900000016')) v(crew, phone)
  JOIN crew c ON c.code = v.crew JOIN account a ON a.phone = v.phone;

INSERT INTO crew_member (crew_id, full_name, role, valid_from, note)
SELECT c.id, v.name, 'WORKER', DATE '2026-09-01', v.note
  FROM (VALUES ('TCT-01', 'Nguyễn Văn Tuấn', NULL), ('TCT-01', 'Nguyễn Văn Tuấn', 'quê Nam Định'),
               ('TCT-01', 'Phan Văn Hòa', NULL), ('TBT-01', 'Lò Văn Thắng', NULL)) v(crew, name, note)
  JOIN crew c ON c.code = v.crew;

-- ---------------------------------------------------------------- dự án, hạng mục, khu vực
INSERT INTO project (code, name, location, investor, planned_start_date, planned_end_date, created_by, description)
VALUES ('NXA', 'Nhà xưởng sản xuất Khu A', 'Lô A, khu công nghiệp (giả định)', 'Công ty TNHH Sản xuất Minh Phát (giả định)',
        DATE '2026-10-05', DATE '2027-04-30', acc('0900000001'), 'Dự án chạy thử');
-- dòng ngưỡng mặc định do trigger trg_project_threshold_default (002) tạo
INSERT INTO project_threshold (project_id) SELECT id FROM project WHERE code = 'NXA' ON CONFLICT (project_id) DO NOTHING;

INSERT INTO project_section (project_id, code, name)
SELECT p.id, v.code, v.name FROM project p,
  (VALUES ('NX', 'Nhà xưởng'), ('VP', 'Nhà văn phòng'), ('HT', 'Hạ tầng ngoài nhà')) v(code, name)
 WHERE p.code = 'NXA';

INSERT INTO area (section_id, project_id, code, name, location_desc)
SELECT s.id, s.project_id, v.code, v.name, v.loc FROM project_section s JOIN (VALUES
  ('NX', 'K1', 'Khu 1', 'Trục 1–5; 15 móng khung chính'), ('NX', 'K2', 'Khu 2', 'Trục 6–9; 12 móng'),
  ('NX', 'K3', 'Khu 3', 'Trục 10–13; 12 móng'),
  ('VP', 'T1', 'Tầng 1', NULL), ('VP', 'T2', 'Tầng 2', NULL), ('VP', 'MAI', 'Mái', NULL),
  ('HT', 'BN', 'Bể nước chữa cháy và nhà bơm', NULL), ('HT', 'TBA', 'Trạm biến áp', NULL),
  ('HT', 'DS', 'Đường, sân, bãi xe', NULL)) v(sec, code, name, loc) ON v.sec = s.code;

-- ---------------------------------------------------------------- ban chỉ huy, khu vực phụ trách, Tổ tham gia
INSERT INTO project_member (project_id, account_id, role)
SELECT p.id, acc(v.phone), v.role FROM project p, (VALUES
  ('0900000002', 'PROJECT_MANAGER'), ('0900000003', 'COORDINATOR'), ('0900000004', 'COORDINATOR'),
  ('0900000005', 'QC'), ('0900000006', 'QC')) v(phone, role) WHERE p.code = 'NXA';

INSERT INTO area_assignment (member_id, area_id, project_id)
SELECT m.id, a.id, m.project_id FROM project_member m JOIN account ac ON ac.id = m.account_id
  JOIN area a ON a.project_id = m.project_id
 WHERE m.role = 'COORDINATOR'
   AND ((ac.phone = '0900000003' AND a.code IN ('K1', 'K2')) OR (ac.phone = '0900000004' AND a.code NOT IN ('K1', 'K2')));

INSERT INTO project_crew (project_id, crew_id, joined_on)
SELECT p.id, c.id, DATE '2026-10-05' FROM project p CROSS JOIN crew c WHERE p.code = 'NXA';

-- ---------------------------------------------------------------- Loại công việc
INSERT INTO work_type (project_id, code, name, trade_id)
SELECT p.id, v.code, v.name, t.id FROM project p, (VALUES
  ('LCV-01', 'Đào hố móng', 'Đất và máy'), ('LCV-02', 'Cốt thép móng', 'Cốt thép'),
  ('LCV-03', 'Cốp pha móng', 'Cốp pha'),   ('LCV-04', 'Đổ bê tông móng', 'Bê tông'),
  ('LCV-05', 'Lấp đất hố móng', 'Đất và máy'), ('LCV-06', 'Đổ bê tông nền', 'Bê tông'),
  ('LCV-07', 'Xây tường', 'Nề'), ('LCV-08', 'Trát tường', 'Nề')) v(code, name, trade)
  JOIN trade t ON t.name = v.trade WHERE p.code = 'NXA';

-- ---------------------------------------------------------------- danh mục chất lượng (3.6.3 c, d)
INSERT INTO catalog_version (work_type_id, version_no, drafted_by, change_note)
SELECT w.id, 1, acc('0900000005'), 'Ban hành lần đầu theo danh mục mẫu'
  FROM work_type w WHERE w.code IN ('LCV-02', 'LCV-04', 'LCV-07');

INSERT INTO checklist_item (version_id, item_group, content, is_mandatory, sort_order)
SELECT cv.id, v.grp, v.content, v.mand, v.ord FROM catalog_version cv JOIN work_type w ON w.id = cv.work_type_id
JOIN (VALUES
 ('LCV-02', 'SITE', 'Khu móng không bị tổ khác chiếm', false, 1),
 ('LCV-02', 'MATERIAL', 'Lô thép đã được chấp thuận chủng loại, nghiệm thu đầu vào và có kết quả kéo, uốn đạt', true, 2),
 ('LCV-02', 'MATERIAL', 'Bu lông neo và dưỡng định vị đã có tại công trường', false, 3),
 ('LCV-02', 'LABOR', 'Tổ cốt thép đủ người', false, 4),
 ('LCV-02', 'PREDECESSOR', 'Hố móng của khu đã được nghiệm thu', true, 5),
 ('LCV-02', 'DOCUMENT', 'Bản vẽ móng hiệu lực đã phát cho Tổ, bản cũ đã thu hồi', true, 6),
 ('LCV-02', 'SAFETY', 'Hố đào có rào chắn', true, 7),
 ('LCV-04', 'SITE', 'Khu vực đổ và đường cho xe bê tông không bị chiếm', false, 1),
 ('LCV-04', 'MATERIAL', 'Cấp phối đúng mác đã được chấp thuận', true, 2),
 ('LCV-04', 'MATERIAL', 'Đơn bê tông đã đặt, trạm trộn đã xác nhận giờ giao', false, 3),
 ('LCV-04', 'LABOR', 'Tổ bê tông đủ người để đổ liên tục hết đợt', false, 4),
 ('LCV-04', 'PREDECESSOR', 'Cốt thép, cốp pha, bu lông neo của khu đã được nghiệm thu', true, 5),
 ('LCV-04', 'PREDECESSOR', 'Chi tiết chờ của nhà thầu cơ điện (dây tiếp địa) đã được đặt và xác nhận', true, 6),
 ('LCV-04', 'DOCUMENT', 'Bản vẽ móng hiệu lực và vị trí mạch ngừng cho phép đã phổ biến cho Tổ', true, 7),
 ('LCV-04', 'SAFETY', 'Hố đào có rào chắn', true, 8),
 ('LCV-07', 'SITE', 'Khu vực xây không bị tổ khác chiếm', false, 1),
 ('LCV-07', 'MATERIAL', 'Gạch đúng mẫu đã được chấp thuận', true, 2),
 ('LCV-07', 'MATERIAL', 'Vật tư xây đã về đủ cho phạm vi Công việc', false, 3),
 ('LCV-07', 'LABOR', 'Tổ nề đủ người', false, 4),
 ('LCV-07', 'PREDECESSOR', 'Dầm hoặc sàn đỡ tường đã được nghiệm thu và đã tháo cốp pha', true, 5),
 ('LCV-07', 'DOCUMENT', 'Bản vẽ kiến trúc hiệu lực, có vị trí và kích thước lỗ cửa', true, 6),
 ('LCV-07', 'SAFETY', 'Giàn giáo, sàn thao tác khi xây trên cao đã được kiểm tra', true, 7)
) v(wt, grp, content, mand, ord) ON v.wt = w.code;

INSERT INTO inspection_point (version_id, name, timing, sort_order)
SELECT cv.id, v.name, v.timing, v.ord FROM catalog_version cv JOIN work_type w ON w.id = cv.work_type_id
JOIN (VALUES ('LCV-02', 'Kiểm cốt thép và bu lông neo', 'AFTER', 1),
             ('LCV-04', 'Kiểm trước khi đổ', 'BEFORE', 1),
             ('LCV-04', 'Kiểm sau khi đổ', 'AFTER', 2),
             ('LCV-07', 'Kiểm tường xây', 'AFTER', 1)) v(wt, name, timing, ord) ON v.wt = w.code;

INSERT INTO inspection_criterion (point_id, content, sort_order)
SELECT p.id, v.content, v.ord FROM inspection_point p
JOIN (VALUES
 ('Kiểm cốt thép và bu lông neo', 'Chủng loại, số thanh, khoảng cách thép và đai cổ móng đúng bản vẽ hiệu lực; ghi số phiên bản bản vẽ đã đối chiếu', 1),
 ('Kiểm cốt thép và bu lông neo', 'Đủ con kê; mối nối, buộc thép chắc chắn; thép sạch', 2),
 ('Kiểm cốt thép và bu lông neo', 'Bu lông neo đúng tọa độ, cao độ theo số đo trắc đạc', 3),
 ('Kiểm cốt thép và bu lông neo', 'Kiểm từng móng trong khu, không kiểm xác suất', 4),
 ('Kiểm trước khi đổ', 'Hố móng và lòng cốp pha sạch, không đọng nước', 1),
 ('Kiểm trước khi đổ', 'Cốp pha kín, chắc, không hở chân', 2),
 ('Kiểm trước khi đổ', 'Cốt thép, con kê, bu lông neo không bị xê dịch so với lần kiểm trước', 3),
 ('Kiểm sau khi đổ', 'Bu lông neo đo lại sau khi đổ vẫn đúng vị trí', 1),
 ('Kiểm sau khi đổ', 'Phiếu giao và độ sụt của từng xe đạt; có ghi vị trí đổ của từng xe', 2),
 ('Kiểm sau khi đổ', 'Bê tông được che phủ, giữ ẩm để bảo dưỡng', 3),
 ('Kiểm tường xây', 'Vị trí, kích thước tường và lỗ cửa đúng bản vẽ hiệu lực', 1),
 ('Kiểm tường xây', 'Lanh tô đặt đủ ở các lỗ cửa có lanh tô theo thiết kế', 2),
 ('Kiểm tường xây', 'Tường phẳng, kín, không có lỗi nhìn thấy', 3),
 ('Kiểm tường xây', 'Gạch đúng mẫu đã được chấp thuận', 4)) v(point, content, ord) ON v.point = p.name;

UPDATE inspection_criterion SET method_tolerance = 'Dung sai theo thiết kế và tiêu chuẩn của dự án'
 WHERE content LIKE 'Bu lông neo%' OR content LIKE 'Chủng loại%' OR content LIKE 'Tường phẳng%';

-- QC gửi đề xuất, Quản lý dự án ban hành
SELECT act(acc('0900000005'), 'SUBMIT', NULL, 'QC');
UPDATE catalog_version SET status = 'PENDING';
SELECT act(acc('0900000002'), 'ISSUE', NULL, 'PROJECT_MANAGER');
UPDATE catalog_version SET status = 'EFFECTIVE', issued_by = acc('0900000002'), issued_at = now();

-- Kích hoạt dự án (đã có QC hiệu lực)
SELECT act(acc('0900000002'), 'ACTIVATE', NULL, 'PROJECT_MANAGER');
UPDATE project SET status = 'ACTIVE' WHERE code = 'NXA';
COMMIT;
