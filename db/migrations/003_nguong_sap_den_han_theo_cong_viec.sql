-- =====================================================================
-- MIGRATION 003 – Ngưỡng sắp đến hạn theo độ dài từng Công việc (issue #77; FR-33 (2))
-- Ngưỡng của Công việc = min(ngưỡng dự án, số ngày làm − 1), không nhỏ hơn 0.
-- Số ngày làm = hạn hiệu lực − ngày bắt đầu + 1.
-- Chỉ đổi cột is_due_soon; các cột khác giữ nguyên như 002.
-- =====================================================================
SET search_path TO vinacon;

CREATE OR REPLACE VIEW v_task_tracking AS
SELECT t.id AS task_id, t.project_id, t.area_id, t.code, t.name, t.status, t.due_date, t.suspended_days,
       t.effective_due_date, c.code AS crew_code,
       (t.status IN ('UNASSIGNED', 'AWAITING_ACCEPTANCE', 'ACCEPTED', 'IN_PROGRESS')
        AND vn_today() > t.effective_due_date) AS is_overdue,
       (t.status IN ('UNASSIGNED', 'AWAITING_ACCEPTANCE', 'ACCEPTED', 'IN_PROGRESS')
        AND vn_today() BETWEEN t.effective_due_date
                           - least(th.due_soon_days, greatest(t.effective_due_date - t.planned_start_date, 0))
                           AND t.effective_due_date) AS is_due_soon,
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
