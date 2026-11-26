-- Issue #140: ngưỡng cập nhật tiến độ và trạng thái sức khỏe Công việc.
SET search_path TO vinacon;

ALTER TABLE project_threshold
    ADD COLUMN stale_progress_days smallint NOT NULL DEFAULT 2,
    ADD CONSTRAINT ck_threshold_stale_progress_positive CHECK (stale_progress_days > 0);

CREATE INDEX ix_progress_applied_latest
    ON progress_update (task_id, recorded_at DESC)
    WHERE is_applied;
CREATE INDEX ix_history_task_started
    ON task_status_history (task_id, changed_at DESC)
    WHERE to_status = 'IN_PROGRESS';

CREATE OR REPLACE VIEW v_task_health AS
SELECT t.id AS task_id,
       t.project_id,
       t.area_id,
       t.work_type_id,
       t.code,
       t.name,
       t.status,
       t.progress_step,
       t.planned_start_date,
       t.due_date,
       t.effective_due_date,
       t.suspended_days,
       t.planned_quantity,
       t.cumulative_quantity,
       t.unit,
       assignment.crew_id,
       tracking.is_overdue,
       tracking.is_due_soon,
       tracking.acceptance_overdue,
       CASE
         WHEN t.status IN ('UNASSIGNED', 'AWAITING_ACCEPTANCE', 'ACCEPTED') THEN 0
         WHEN t.status IN ('CONSTRUCTION_DONE', 'PASSED', 'CREW_REPORTED', 'COMPLETED') THEN 100
         WHEN t.status = 'REWORK_REQUIRED' OR t.status = 'CANCELLED' THEN NULL
         WHEN t.progress_step = 'P25' THEN 25
         WHEN t.progress_step = 'P50' THEN 50
         WHEN t.progress_step = 'P75' THEN 75
         WHEN t.progress_step = 'NEAR_DONE' THEN 90
         ELSE 0
       END::smallint AS actual_percent,
       CASE WHEN t.status = 'CANCELLED' THEN NULL ELSE
         round(100.0 * greatest(0, least(
           (vn_today() - t.planned_start_date + 1 - t.suspended_days)::numeric
             / (t.due_date - t.planned_start_date + 1),
           1
         )), 1)
       END AS planned_percent,
       (t.status IN ('UNASSIGNED', 'AWAITING_ACCEPTANCE', 'ACCEPTED')
          AND vn_today() > t.planned_start_date) AS late_start,
       coalesce((t.status = 'IN_PROGRESS'
          AND vn_today() - (coalesce(latest_update.recorded_at, latest_start.changed_at)
                               AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= threshold.stale_progress_days), false)
         AS is_stale,
       coalesce(rework.rework_count, 0) AS rework_count,
       tracking.consecutive_fail_reached,
       CASE
         WHEN t.status <> 'SUSPENDED' AND tracking.is_overdue THEN 'OVERDUE'
         WHEN t.status <> 'SUSPENDED' AND (
           (t.status = 'IN_PROGRESS' AND round(100.0 * greatest(0, least(
             (vn_today() - t.planned_start_date + 1 - t.suspended_days)::numeric
               / (t.due_date - t.planned_start_date + 1), 1
           )), 1) - CASE t.progress_step
                    WHEN 'P25' THEN 25 WHEN 'P50' THEN 50 WHEN 'P75' THEN 75
                    WHEN 'NEAR_DONE' THEN 90 ELSE 0 END >= 25)
           OR (t.status IN ('UNASSIGNED', 'AWAITING_ACCEPTANCE', 'ACCEPTED')
               AND vn_today() > t.planned_start_date)
         ) THEN 'BEHIND'
         WHEN t.status <> 'SUSPENDED' AND tracking.is_due_soon THEN 'DUE_SOON'
         ELSE 'ON_TRACK'
       END AS progress_label,
       (t.status = 'REWORK_REQUIRED'
         OR coalesce((t.status = 'IN_PROGRESS' AND vn_today() - (coalesce(latest_update.recorded_at, latest_start.changed_at)
              AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= threshold.stale_progress_days), false)
         OR tracking.consecutive_fail_reached
         OR tracking.open_blocking_issues > 0
         OR tracking.acceptance_overdue
         OR tracking.inspection_wait_overdue) AS needs_attention,
       NULL::date AS behind_since
  FROM task t
  JOIN project_threshold threshold ON threshold.project_id = t.project_id
  JOIN v_task_tracking tracking ON tracking.task_id = t.id
  LEFT JOIN crew_assignment assignment ON assignment.task_id = t.id AND assignment.revoked_at IS NULL
  LEFT JOIN LATERAL (
        SELECT max(p_update.recorded_at) AS recorded_at
          FROM progress_update p_update
         WHERE p_update.task_id = t.id AND p_update.is_applied
  ) latest_update ON true
  LEFT JOIN LATERAL (
        SELECT history.changed_at
          FROM task_status_history history
         WHERE history.task_id = t.id AND history.to_status = 'IN_PROGRESS'
         ORDER BY history.changed_at DESC, history.id DESC LIMIT 1
  ) latest_start ON true
  LEFT JOIN LATERAL (
        SELECT count(*)::integer AS rework_count
          FROM inspection failed
         WHERE failed.task_id = t.id AND failed.conclusion = 'FAIL'
           AND failed.apply_status <> 'NOT_APPLIED'
  ) rework ON true;
