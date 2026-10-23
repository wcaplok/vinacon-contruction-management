-- =====================================================================
-- CƠ SỞ DỮ LIỆU HỆ THỐNG QUẢN LÝ CÔNG VIỆC THI CÔNG VÀ KIỂM SOÁT CHẤT LƯỢNG
-- VINACON – PostgreSQL 16
-- Căn cứ: SRS mục 3.4 (DATA-01–DATA-32), 3.6.1, 3.6.2; FR-01–FR-53; NFR-10–NFR-16
-- =====================================================================

DROP SCHEMA IF EXISTS vinacon CASCADE;
CREATE SCHEMA vinacon;
SET search_path TO vinacon;

CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- gen_random_uuid()

-- Biến phiên do backend đặt đầu mỗi giao dịch (SET LOCAL):
--   app.actor_id    : id tài khoản thực hiện
--   app.actor_role  : vai trò dùng cho thao tác (ADMIN, PROJECT_MANAGER, COORDINATOR, QC, CREW_LEADER, SYSTEM)
--   app.action      : mã thao tác nghiệp vụ (ví dụ ASSIGN, START, INSPECT_PASS)
--   app.reason      : lý do (nếu có)
--   app.device_time : thời điểm ghi trên máy (dữ liệu ghi khi mất kết nối)
--   app.client_uuid : mã gửi từ máy của thao tác (nếu có)

CREATE FUNCTION app_setting(p_name text) RETURNS text
LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting(p_name, true), '') $$;

-- =====================================================================
-- D1. TÀI KHOẢN VÀ QUYỀN
-- =====================================================================

CREATE TABLE account (
    id                    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    phone                 varchar(15)  NOT NULL,
    full_name             varchar(100) NOT NULL,
    email                 varchar(255),
    job_title             varchar(100),
    is_admin              boolean      NOT NULL DEFAULT false,
    status                varchar(10)  NOT NULL DEFAULT 'ACTIVE',
    lock_reason           varchar(255),
    locked_at             timestamptz,
    password_hash         varchar(255) NOT NULL,
    must_change_password  boolean      NOT NULL DEFAULT true,
    failed_login_count    smallint     NOT NULL DEFAULT 0,
    login_blocked_until   timestamptz,
    created_at            timestamptz  NOT NULL DEFAULT now(),
    updated_at            timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT uq_account_phone UNIQUE (phone),
    CONSTRAINT ck_account_phone CHECK (phone ~ '^[0-9]{9,15}$'),
    CONSTRAINT ck_account_status CHECK (status IN ('ACTIVE', 'LOCKED')),
    CONSTRAINT ck_account_lock CHECK ((status = 'LOCKED') = (lock_reason IS NOT NULL AND locked_at IS NOT NULL)),
    CONSTRAINT ck_account_failed CHECK (failed_login_count >= 0)
);

CREATE TABLE auth_session (
    id                uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id        bigint       NOT NULL REFERENCES account(id),
    channel           varchar(10)  NOT NULL,
    token_hash        varchar(128) NOT NULL,
    device_platform   varchar(10),
    push_token        varchar(255),
    created_at        timestamptz  NOT NULL DEFAULT now(),
    last_activity_at  timestamptz  NOT NULL DEFAULT now(),
    expires_at        timestamptz,
    ended_at          timestamptz,
    end_reason        varchar(20),
    CONSTRAINT uq_session_token UNIQUE (token_hash),
    CONSTRAINT ck_session_channel CHECK (channel IN ('WEB', 'MOBILE')),
    CONSTRAINT ck_session_platform CHECK (device_platform IN ('ANDROID', 'IOS')),
    CONSTRAINT ck_session_web CHECK (channel = 'MOBILE' OR (expires_at IS NOT NULL AND push_token IS NULL AND device_platform IS NULL)),
    CONSTRAINT ck_session_push CHECK (push_token IS NULL OR device_platform IS NOT NULL),
    CONSTRAINT ck_session_end CHECK ((ended_at IS NULL) = (end_reason IS NULL)),
    CONSTRAINT ck_session_end_reason CHECK (end_reason IN ('LOGOUT', 'EXPIRED', 'ACCOUNT_LOCKED', 'PASSWORD_RESET'))
);

-- =====================================================================
-- D2. TỔ
-- =====================================================================

CREATE TABLE trade (
    id    smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name  varchar(50) NOT NULL,
    CONSTRAINT uq_trade_name UNIQUE (name)
);

CREATE TABLE crew (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code        varchar(20)  NOT NULL,
    name        varchar(100) NOT NULL,
    trade_id    smallint     NOT NULL REFERENCES trade(id),
    status      varchar(10)  NOT NULL DEFAULT 'ACTIVE',
    note        varchar(255),
    created_at  timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT uq_crew_code UNIQUE (code),
    CONSTRAINT ck_crew_status CHECK (status IN ('ACTIVE', 'INACTIVE'))
);

CREATE TABLE crew_member (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    crew_id     bigint       NOT NULL REFERENCES crew(id),
    full_name   varchar(100) NOT NULL,
    role        varchar(10)  NOT NULL,
    account_id  bigint       REFERENCES account(id),
    valid_from  date         NOT NULL DEFAULT current_date,
    valid_to    date,
    note        varchar(255),
    created_at  timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT ck_crew_member_role CHECK (role IN ('LEADER', 'WORKER')),
    CONSTRAINT ck_crew_member_account CHECK ((role = 'LEADER') = (account_id IS NOT NULL)),
    CONSTRAINT ck_crew_member_dates CHECK (valid_to IS NULL OR valid_to >= valid_from),
    CONSTRAINT ck_crew_member_name CHECK (btrim(full_name) <> '')
);
-- RL-03: tối đa một dòng Tổ trưởng hiệu lực mỗi Tổ (tối thiểu một: trigger trg_crew_leader_check)
CREATE UNIQUE INDEX uq_crew_one_leader ON crew_member (crew_id) WHERE role = 'LEADER' AND valid_to IS NULL;
CREATE INDEX ix_crew_member_crew ON crew_member (crew_id, valid_from);
CREATE INDEX ix_crew_member_account ON crew_member (account_id) WHERE account_id IS NOT NULL AND valid_to IS NULL;

-- =====================================================================
-- D3. DỰ ÁN
-- =====================================================================

CREATE TABLE project (
    id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code                varchar(20)  NOT NULL,
    name                varchar(200) NOT NULL,
    location            varchar(255),
    investor            varchar(200),
    planned_start_date  date,
    planned_end_date    date,
    status              varchar(10)  NOT NULL DEFAULT 'PREPARING',
    description         text,
    created_by          bigint       NOT NULL REFERENCES account(id),
    created_at          timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT uq_project_code UNIQUE (code),
    CONSTRAINT ck_project_status CHECK (status IN ('PREPARING', 'ACTIVE', 'SUSPENDED', 'CLOSED')),
    CONSTRAINT ck_project_dates CHECK (planned_end_date IS NULL OR planned_start_date IS NULL OR planned_end_date >= planned_start_date)
);

CREATE TABLE project_threshold (
    project_id              bigint   PRIMARY KEY REFERENCES project(id),
    acceptance_wait_hours   smallint NOT NULL DEFAULT 24,
    due_soon_days           smallint NOT NULL DEFAULT 2,
    issue_resolve_hours     smallint NOT NULL DEFAULT 48,
    review_wait_hours       smallint NOT NULL DEFAULT 24,
    inspection_wait_hours   smallint NOT NULL DEFAULT 24,
    consecutive_fail_limit  smallint NOT NULL DEFAULT 3,
    updated_at              timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ck_threshold_positive CHECK (acceptance_wait_hours > 0 AND due_soon_days > 0 AND issue_resolve_hours > 0
                                            AND review_wait_hours > 0 AND inspection_wait_hours > 0 AND consecutive_fail_limit > 0)
);

CREATE TABLE project_section (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    project_id  bigint       NOT NULL REFERENCES project(id),
    code        varchar(20)  NOT NULL,
    name        varchar(200) NOT NULL,
    is_active   boolean      NOT NULL DEFAULT true,
    CONSTRAINT uq_section_code UNIQUE (project_id, code),
    CONSTRAINT uq_section_project UNIQUE (id, project_id)
);

CREATE TABLE area (
    id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    section_id     bigint       NOT NULL,
    project_id     bigint       NOT NULL,
    code           varchar(20)  NOT NULL,
    name           varchar(200) NOT NULL,
    location_desc  varchar(255),
    is_active      boolean      NOT NULL DEFAULT true,
    CONSTRAINT fk_area_section FOREIGN KEY (section_id, project_id) REFERENCES project_section (id, project_id),
    CONSTRAINT uq_area_code UNIQUE (section_id, code),
    CONSTRAINT uq_area_project UNIQUE (id, project_id)
);

-- project_member, area_assignment thuộc kho D1 Tài khoản và quyền (SRS FR-11 ghi D1: vai trò trong dự án và khu vực phụ trách);
-- đặt ở đây vì khóa ngoại cần project và area tạo trước.
CREATE TABLE project_member (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    project_id  bigint      NOT NULL REFERENCES project(id),
    account_id  bigint      NOT NULL REFERENCES account(id),
    role        varchar(20) NOT NULL,
    valid_from  timestamptz NOT NULL DEFAULT now(),
    valid_to    timestamptz,
    CONSTRAINT ck_member_role CHECK (role IN ('PROJECT_MANAGER', 'COORDINATOR', 'QC')),
    CONSTRAINT ck_member_dates CHECK (valid_to IS NULL OR valid_to >= valid_from),
    CONSTRAINT uq_member_project UNIQUE (id, project_id)
);
-- FR-11: vai trò đã có hiệu lực thì không thêm trùng
CREATE UNIQUE INDEX uq_member_active ON project_member (project_id, account_id, role) WHERE valid_to IS NULL;
CREATE INDEX ix_member_account ON project_member (account_id) WHERE valid_to IS NULL;

CREATE TABLE area_assignment (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    member_id   bigint      NOT NULL,
    area_id     bigint      NOT NULL,
    project_id  bigint      NOT NULL,
    valid_from  timestamptz NOT NULL DEFAULT now(),
    valid_to    timestamptz,
    CONSTRAINT fk_aa_member FOREIGN KEY (member_id, project_id) REFERENCES project_member (id, project_id),
    CONSTRAINT fk_aa_area FOREIGN KEY (area_id, project_id) REFERENCES area (id, project_id),
    CONSTRAINT ck_aa_dates CHECK (valid_to IS NULL OR valid_to >= valid_from)
);
CREATE UNIQUE INDEX uq_area_assignment_active ON area_assignment (member_id, area_id) WHERE valid_to IS NULL;
CREATE INDEX ix_area_assignment_area ON area_assignment (area_id) WHERE valid_to IS NULL;

CREATE TABLE project_crew (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    project_id    bigint       NOT NULL REFERENCES project(id),
    crew_id       bigint       NOT NULL REFERENCES crew(id),
    joined_on     date         NOT NULL DEFAULT current_date,
    left_on       date,
    leave_reason  varchar(255),
    CONSTRAINT ck_pc_dates CHECK (left_on IS NULL OR left_on >= joined_on),
    CONSTRAINT ck_pc_reason CHECK ((left_on IS NULL) = (leave_reason IS NULL))
);
CREATE UNIQUE INDEX uq_project_crew_active ON project_crew (project_id, crew_id) WHERE left_on IS NULL;
CREATE INDEX ix_project_crew_crew ON project_crew (crew_id) WHERE left_on IS NULL;

-- =====================================================================
-- D4. DANH MỤC CHẤT LƯỢNG
-- =====================================================================

CREATE TABLE work_type (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    project_id   bigint       NOT NULL REFERENCES project(id),
    code         varchar(20)  NOT NULL,
    name         varchar(200) NOT NULL,
    trade_id     smallint     REFERENCES trade(id),
    description  text,
    is_active    boolean      NOT NULL DEFAULT true,
    created_at   timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT uq_work_type_code UNIQUE (project_id, code),
    CONSTRAINT uq_work_type_project UNIQUE (id, project_id)
);

CREATE TABLE catalog_version (
    id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    work_type_id    bigint      NOT NULL REFERENCES work_type(id),
    version_no      smallint    NOT NULL,
    status          varchar(12) NOT NULL DEFAULT 'DRAFT',
    drafted_by      bigint      NOT NULL REFERENCES account(id),
    created_at      timestamptz NOT NULL DEFAULT now(),
    submitted_at    timestamptz,
    issued_by       bigint      REFERENCES account(id),
    issued_at       timestamptz,
    change_note     text,
    return_reason   text,
    CONSTRAINT uq_catalog_version_no UNIQUE (work_type_id, version_no),
    CONSTRAINT uq_catalog_version_wt UNIQUE (id, work_type_id),
    CONSTRAINT ck_catalog_status CHECK (status IN ('DRAFT', 'PENDING', 'EFFECTIVE', 'SUPERSEDED')),
    CONSTRAINT ck_catalog_issued CHECK ((status IN ('EFFECTIVE', 'SUPERSEDED')) = (issued_by IS NOT NULL AND issued_at IS NOT NULL)),
    CONSTRAINT ck_catalog_version_no CHECK (version_no > 0)
);
-- FR-14: mỗi Loại công việc tối đa một phiên bản Hiệu lực
CREATE UNIQUE INDEX uq_catalog_one_effective ON catalog_version (work_type_id) WHERE status = 'EFFECTIVE';

CREATE TABLE checklist_item (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    version_id    bigint      NOT NULL REFERENCES catalog_version(id) ON DELETE CASCADE,
    item_group    varchar(12) NOT NULL,
    content       text        NOT NULL,
    is_mandatory  boolean     NOT NULL DEFAULT false,
    sort_order    smallint    NOT NULL DEFAULT 0,
    CONSTRAINT ck_checklist_group CHECK (item_group IN ('SITE', 'MATERIAL', 'LABOR', 'PREDECESSOR', 'DOCUMENT', 'SAFETY')),
    CONSTRAINT uq_checklist_item_version UNIQUE (id, version_id)
);
CREATE INDEX ix_checklist_item_version ON checklist_item (version_id, item_group, sort_order);

CREATE TABLE inspection_point (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    version_id  bigint       NOT NULL REFERENCES catalog_version(id) ON DELETE CASCADE,
    name        varchar(200) NOT NULL,
    timing      varchar(6)   NOT NULL,
    sort_order  smallint     NOT NULL DEFAULT 0,
    CONSTRAINT ck_point_timing CHECK (timing IN ('BEFORE', 'AFTER')),
    CONSTRAINT uq_point_version UNIQUE (id, version_id)
);
CREATE INDEX ix_point_version ON inspection_point (version_id, sort_order);

CREATE TABLE inspection_criterion (
    id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    point_id          bigint   NOT NULL REFERENCES inspection_point(id) ON DELETE CASCADE,
    content           text     NOT NULL,
    method_tolerance  text,
    sort_order        smallint NOT NULL DEFAULT 0
);
CREATE INDEX ix_criterion_point ON inspection_criterion (point_id, sort_order);

-- =====================================================================
-- D5. CÔNG VIỆC
-- =====================================================================

-- Quy tắc chuyển trạng thái Công việc (bảng 3.6.1 của SRS); dữ liệu tham chiếu, nạp sẵn
CREATE TABLE task_transition_rule (
    id           smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    rule_no      smallint    NOT NULL,
    from_status  varchar(20),
    action       varchar(20) NOT NULL,
    to_status    varchar(20) NOT NULL,
    to_previous  boolean     NOT NULL DEFAULT false,
    CONSTRAINT uq_transition UNIQUE NULLS NOT DISTINCT (from_status, action, to_status),
    CONSTRAINT ck_transition_no CHECK (rule_no BETWEEN 1 AND 17)
);

CREATE TABLE task (
    id                      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    project_id              bigint        NOT NULL,
    area_id                 bigint        NOT NULL,
    work_type_id            bigint        NOT NULL,
    catalog_version_id      bigint        NOT NULL,
    code                    varchar(30)   NOT NULL,
    name                    varchar(200)  NOT NULL,
    description             text,
    planned_start_date      date          NOT NULL,
    due_date                date          NOT NULL,
    suspended_days          integer       NOT NULL DEFAULT 0,
    effective_due_date      date          GENERATED ALWAYS AS (due_date + suspended_days) STORED,
    planned_quantity        numeric(14,3),
    unit                    varchar(20),
    technical_requirements  text,
    reference_documents     text,
    status                  varchar(20)   NOT NULL DEFAULT 'UNASSIGNED',
    progress_step           varchar(10),
    cumulative_quantity     numeric(14,3) NOT NULL DEFAULT 0,
    created_by              bigint        NOT NULL REFERENCES account(id),
    created_at              timestamptz   NOT NULL DEFAULT now(),
    updated_at              timestamptz   NOT NULL DEFAULT now(),
    CONSTRAINT uq_task_code UNIQUE (project_id, code),
    CONSTRAINT uq_task_project UNIQUE (id, project_id),
    CONSTRAINT uq_task_version UNIQUE (id, catalog_version_id),
    CONSTRAINT fk_task_area FOREIGN KEY (area_id, project_id) REFERENCES area (id, project_id),
    CONSTRAINT fk_task_work_type FOREIGN KEY (work_type_id, project_id) REFERENCES work_type (id, project_id),
    CONSTRAINT fk_task_version FOREIGN KEY (catalog_version_id, work_type_id) REFERENCES catalog_version (id, work_type_id),
    CONSTRAINT ck_task_dates CHECK (due_date >= planned_start_date),
    CONSTRAINT ck_task_status CHECK (status IN ('UNASSIGNED', 'AWAITING_ACCEPTANCE', 'ACCEPTED', 'IN_PROGRESS', 'CONSTRUCTION_DONE',
                                                'REWORK_REQUIRED', 'PASSED', 'CREW_REPORTED', 'COMPLETED', 'SUSPENDED', 'CANCELLED')),
    CONSTRAINT ck_task_step CHECK (progress_step IN ('P25', 'P50', 'P75', 'NEAR_DONE')),
    CONSTRAINT ck_task_quantity CHECK ((planned_quantity IS NULL OR planned_quantity > 0) AND cumulative_quantity >= 0),
    CONSTRAINT ck_task_unit CHECK (planned_quantity IS NULL OR unit IS NOT NULL),
    CONSTRAINT ck_task_suspended CHECK (suspended_days >= 0)
);
CREATE INDEX ix_task_project_status ON task (project_id, status);
CREATE INDEX ix_task_area ON task (area_id, status);
CREATE INDEX ix_task_due ON task (project_id, effective_due_date) WHERE status NOT IN ('COMPLETED', 'CANCELLED');

CREATE TABLE task_predecessor (
    task_id         bigint      NOT NULL,
    predecessor_id  bigint      NOT NULL,
    project_id      bigint      NOT NULL,
    created_by      bigint      NOT NULL REFERENCES account(id),
    created_at      timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (task_id, predecessor_id),
    CONSTRAINT fk_pred_task FOREIGN KEY (task_id, project_id) REFERENCES task (id, project_id) ON DELETE CASCADE,
    CONSTRAINT fk_pred_predecessor FOREIGN KEY (predecessor_id, project_id) REFERENCES task (id, project_id),
    CONSTRAINT ck_pred_self CHECK (task_id <> predecessor_id)
);
CREATE INDEX ix_pred_predecessor ON task_predecessor (predecessor_id);

CREATE TABLE crew_assignment (
    id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    task_id        bigint       NOT NULL REFERENCES task(id),
    crew_id        bigint       NOT NULL REFERENCES crew(id),
    assigned_by    bigint       NOT NULL REFERENCES account(id),
    assigned_at    timestamptz  NOT NULL DEFAULT now(),
    accepted_by    bigint       REFERENCES account(id),
    accepted_at    timestamptz,
    revoked_by     bigint       REFERENCES account(id),
    revoked_at     timestamptz,
    revoke_reason  varchar(255),
    CONSTRAINT ck_assign_accept CHECK ((accepted_by IS NULL) = (accepted_at IS NULL)),
    CONSTRAINT ck_assign_revoke CHECK ((revoked_at IS NULL) = (revoked_by IS NULL) AND (revoked_at IS NULL) = (revoke_reason IS NULL))
);
-- RL-01: mỗi Công việc tối đa một phân công hiệu lực
CREATE UNIQUE INDEX uq_assignment_active ON crew_assignment (task_id) WHERE revoked_at IS NULL;
CREATE INDEX ix_assignment_crew ON crew_assignment (crew_id) WHERE revoked_at IS NULL;

CREATE TABLE checklist_result (
    id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    task_id             bigint      NOT NULL,
    checklist_item_id   bigint      NOT NULL,
    version_id          bigint      NOT NULL,
    result              varchar(10) NOT NULL DEFAULT 'NOT_PASS',
    waived_by_exception_id bigint,
    recorded_by         bigint      REFERENCES account(id),
    recorded_at         timestamptz,
    note                varchar(255),
    CONSTRAINT fk_cr_task FOREIGN KEY (task_id, version_id) REFERENCES task (id, catalog_version_id),
    CONSTRAINT fk_cr_item FOREIGN KEY (checklist_item_id, version_id) REFERENCES checklist_item (id, version_id),
    CONSTRAINT uq_checklist_result UNIQUE (task_id, checklist_item_id),
    CONSTRAINT ck_cr_result CHECK (result IN ('PASS', 'NOT_PASS')),
    CONSTRAINT ck_cr_recorded CHECK ((recorded_by IS NULL) = (recorded_at IS NULL))
);

CREATE TABLE progress_update (
    id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    task_id         bigint        NOT NULL REFERENCES task(id),
    step            varchar(10)   NOT NULL,
    quantity_today  numeric(14,3),
    recorded_by     bigint        NOT NULL REFERENCES account(id),
    recorded_at     timestamptz   NOT NULL,
    received_at     timestamptz   NOT NULL DEFAULT now(),
    is_applied      boolean       NOT NULL DEFAULT true,
    client_uuid     uuid,
    CONSTRAINT ck_pu_step CHECK (step IN ('P25', 'P50', 'P75', 'NEAR_DONE')),
    CONSTRAINT ck_pu_quantity CHECK (quantity_today IS NULL OR quantity_today > 0),
    CONSTRAINT uq_pu_client UNIQUE (client_uuid)
);
CREATE INDEX ix_progress_task ON progress_update (task_id, recorded_at);

CREATE TABLE daily_log (
    id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    task_id             bigint      NOT NULL REFERENCES task(id),
    log_date            date        NOT NULL,
    content             text        NOT NULL,
    worker_count        smallint,
    progress_update_id  bigint      REFERENCES progress_update(id),
    corrects_log_id     bigint      REFERENCES daily_log(id),
    recorded_by         bigint      NOT NULL REFERENCES account(id),
    recorded_at         timestamptz NOT NULL,
    received_at         timestamptz NOT NULL DEFAULT now(),
    client_uuid         uuid,
    CONSTRAINT ck_log_content CHECK (btrim(content) <> ''),
    CONSTRAINT ck_log_workers CHECK (worker_count IS NULL OR worker_count > 0),
    CONSTRAINT uq_log_client UNIQUE (client_uuid)
);
CREATE INDEX ix_log_task ON daily_log (task_id, log_date);

CREATE TABLE crew_report (
    id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    task_id          bigint       NOT NULL REFERENCES task(id),
    submission_no    smallint     NOT NULL,
    summary          text         NOT NULL,
    has_backlog      boolean      NOT NULL DEFAULT false,
    backlog_note     text,
    submitted_by     bigint       NOT NULL REFERENCES account(id),
    submitted_at     timestamptz  NOT NULL DEFAULT now(),
    is_proxy         boolean      NOT NULL DEFAULT false,
    proxy_reason     varchar(255),
    revision_reason  varchar(255),
    reviewed_by      bigint       REFERENCES account(id),
    reviewed_at      timestamptz,
    CONSTRAINT uq_crew_report_no UNIQUE (task_id, submission_no),
    CONSTRAINT ck_report_summary CHECK (btrim(summary) <> ''),
    CONSTRAINT ck_report_backlog CHECK (NOT has_backlog OR btrim(coalesce(backlog_note, '')) <> ''),
    CONSTRAINT ck_report_proxy CHECK (is_proxy = (proxy_reason IS NOT NULL)),
    CONSTRAINT ck_report_review CHECK ((revision_reason IS NULL OR reviewed_by IS NOT NULL) AND (reviewed_by IS NULL) = (reviewed_at IS NULL))
);

CREATE TABLE task_status_history (
    id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    task_id         bigint      NOT NULL REFERENCES task(id) ON DELETE CASCADE,
    rule_no         smallint    NOT NULL,
    action          varchar(20) NOT NULL,
    from_status     varchar(20),
    to_status       varchar(20) NOT NULL,
    changed_by      bigint      REFERENCES account(id),
    changed_at      timestamptz NOT NULL DEFAULT now(),
    device_time     timestamptz,
    reason          text,
    inspection_id   bigint,
    client_uuid     uuid,
    CONSTRAINT uq_history_client UNIQUE (client_uuid)
);
CREATE INDEX ix_history_task ON task_status_history (task_id, changed_at);
CREATE INDEX ix_history_to ON task_status_history (to_status, changed_at);

-- =====================================================================
-- D6. YÊU CẦU VÀ NGOẠI LỆ
-- =====================================================================

CREATE TABLE review_request (
    id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    task_id          bigint       NOT NULL REFERENCES task(id),
    assignment_id    bigint       NOT NULL REFERENCES crew_assignment(id),
    requested_by     bigint       NOT NULL REFERENCES account(id),
    requested_at     timestamptz  NOT NULL DEFAULT now(),
    reason_code      varchar(20)  NOT NULL,
    proposal         varchar(20),
    note             text,
    status           varchar(10)  NOT NULL DEFAULT 'PENDING',
    decision         varchar(12),
    response         text,
    decided_by       bigint       REFERENCES account(id),
    decided_at       timestamptz,
    withdrawn_at     timestamptz,
    withdraw_reason  varchar(255),
    CONSTRAINT ck_rr_reason CHECK (reason_code IN ('SHORT_STAFFED', 'OVERLOADED', 'BUSY_ELSEWHERE', 'OTHER')),
    CONSTRAINT ck_rr_proposal CHECK (proposal IN ('RESCHEDULE', 'CHANGE_CREW')),
    CONSTRAINT ck_rr_status CHECK (status IN ('PENDING', 'DECIDED', 'WITHDRAWN')),
    CONSTRAINT ck_rr_decision CHECK (decision IN ('KEEP', 'RESCHEDULE', 'REVOKE')),
    CONSTRAINT ck_rr_decided CHECK ((status = 'DECIDED') = (decision IS NOT NULL AND decided_by IS NOT NULL AND decided_at IS NOT NULL)),
    CONSTRAINT ck_rr_withdrawn CHECK ((status = 'WITHDRAWN') = (withdrawn_at IS NOT NULL AND withdraw_reason IS NOT NULL))
);
-- FR-20: mỗi Công việc chỉ một yêu cầu đang chờ xét
CREATE UNIQUE INDEX uq_review_pending ON review_request (task_id) WHERE status = 'PENDING';

CREATE TABLE start_exception (
    id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    task_id        bigint       NOT NULL REFERENCES task(id),
    assignment_id  bigint       NOT NULL REFERENCES crew_assignment(id),
    requested_by   bigint       NOT NULL REFERENCES account(id),
    requested_at   timestamptz  NOT NULL DEFAULT now(),
    reason         text         NOT NULL,
    risk           text         NOT NULL,
    mitigation     text         NOT NULL,
    status         varchar(10)  NOT NULL DEFAULT 'PENDING',
    decided_by     bigint       REFERENCES account(id),
    decided_at     timestamptz,
    decision_note  text,
    closed_at      timestamptz,
    close_reason   varchar(255),
    CONSTRAINT ck_ex_status CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN', 'EXPIRED')),
    CONSTRAINT ck_ex_decided CHECK ((status IN ('APPROVED', 'REJECTED') OR (status = 'EXPIRED')) = (decided_by IS NOT NULL AND decided_at IS NOT NULL)),
    CONSTRAINT ck_ex_closed CHECK ((status IN ('WITHDRAWN', 'EXPIRED')) = (closed_at IS NOT NULL AND close_reason IS NOT NULL)),
    CONSTRAINT ck_ex_rejected_note CHECK (status <> 'REJECTED' OR decision_note IS NOT NULL)
);
CREATE INDEX ix_exception_task ON start_exception (task_id, status);

CREATE TABLE start_exception_item (
    id                   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    exception_id         bigint NOT NULL REFERENCES start_exception(id),
    checklist_item_id    bigint REFERENCES checklist_item(id),
    predecessor_task_id  bigint REFERENCES task(id),
    CONSTRAINT ck_exi_one CHECK ((checklist_item_id IS NULL) <> (predecessor_task_id IS NULL)),
    CONSTRAINT uq_exi_item UNIQUE (exception_id, checklist_item_id),
    CONSTRAINT uq_exi_pred UNIQUE (exception_id, predecessor_task_id)
);

ALTER TABLE checklist_result
    ADD CONSTRAINT fk_cr_exception FOREIGN KEY (waived_by_exception_id) REFERENCES start_exception(id);

-- =====================================================================
-- D7. KIỂM TRA
-- =====================================================================

CREATE TABLE inspection_request (
    id                   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    task_id              bigint       NOT NULL,
    inspection_point_id  bigint       NOT NULL,
    version_id           bigint       NOT NULL,
    request_type         varchar(10)  NOT NULL,
    is_supplementary     boolean      NOT NULL DEFAULT false,
    created_by           bigint       REFERENCES account(id),
    note                 varchar(255),
    queued_at            timestamptz  NOT NULL DEFAULT now(),
    status               varchar(10)  NOT NULL DEFAULT 'WAITING',
    closed_at            timestamptz,
    withdraw_reason      varchar(255),
    CONSTRAINT fk_ir_task FOREIGN KEY (task_id, version_id) REFERENCES task (id, catalog_version_id),
    CONSTRAINT fk_ir_point FOREIGN KEY (inspection_point_id, version_id) REFERENCES inspection_point (id, version_id),
    CONSTRAINT uq_ir_task_point UNIQUE (id, task_id, inspection_point_id),
    CONSTRAINT ck_ir_type CHECK (request_type IN ('BEFORE', 'AFTER', 'REINSPECT')),
    CONSTRAINT ck_ir_status CHECK (status IN ('WAITING', 'ON_HOLD', 'INSPECTED', 'WITHDRAWN')),
    CONSTRAINT ck_ir_closed CHECK ((status IN ('INSPECTED', 'WITHDRAWN')) = (closed_at IS NOT NULL)),
    CONSTRAINT ck_ir_withdraw CHECK ((status = 'WITHDRAWN') = (withdraw_reason IS NOT NULL)),
    CONSTRAINT ck_ir_supplementary CHECK (NOT is_supplementary OR request_type = 'AFTER')
);
-- FR-23, FR-37: mỗi mốc của một Công việc tối đa một yêu cầu đang mở
CREATE UNIQUE INDEX uq_ir_open ON inspection_request (task_id, inspection_point_id) WHERE status IN ('WAITING', 'ON_HOLD');
CREATE INDEX ix_ir_queue ON inspection_request (queued_at) WHERE status = 'WAITING';

CREATE TABLE inspection (
    id                      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    request_id              bigint       NOT NULL,
    task_id                 bigint       NOT NULL,
    inspection_point_id     bigint       NOT NULL,
    crew_id                 bigint       NOT NULL REFERENCES crew(id),
    inspector_id            bigint       NOT NULL REFERENCES account(id),
    recorded_at             timestamptz  NOT NULL,
    received_at             timestamptz  NOT NULL DEFAULT now(),
    conclusion              varchar(4)   NOT NULL,
    remark                  text,
    previous_inspection_id  bigint       REFERENCES inspection(id),
    apply_status            varchar(12)  NOT NULL DEFAULT 'APPLIED',
    client_uuid             uuid,
    CONSTRAINT fk_insp_request FOREIGN KEY (request_id, task_id, inspection_point_id)
        REFERENCES inspection_request (id, task_id, inspection_point_id),
    CONSTRAINT uq_insp_request UNIQUE (request_id),
    CONSTRAINT uq_insp_client UNIQUE (client_uuid),
    CONSTRAINT ck_insp_conclusion CHECK (conclusion IN ('PASS', 'FAIL')),
    CONSTRAINT ck_insp_apply CHECK (apply_status IN ('APPLIED', 'HELD', 'NOT_APPLIED'))
);
CREATE INDEX ix_insp_task_point ON inspection (task_id, inspection_point_id, recorded_at);
CREATE INDEX ix_insp_crew ON inspection (crew_id, recorded_at);

ALTER TABLE task_status_history
    ADD CONSTRAINT fk_history_inspection FOREIGN KEY (inspection_id) REFERENCES inspection(id);

CREATE TABLE criterion_result (
    id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    inspection_id       bigint     NOT NULL REFERENCES inspection(id),
    criterion_id        bigint     NOT NULL REFERENCES inspection_criterion(id),
    result              varchar(4) NOT NULL,
    defect_description  text,
    CONSTRAINT uq_criterion_result UNIQUE (inspection_id, criterion_id),
    CONSTRAINT uq_criterion_result_insp UNIQUE (id, inspection_id),
    CONSTRAINT ck_crit_result CHECK (result IN ('PASS', 'FAIL')),
    CONSTRAINT ck_crit_defect CHECK ((result = 'FAIL') = (btrim(coalesce(defect_description, '')) <> ''))
);

CREATE TABLE inspection_photo (
    id                   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    inspection_id        bigint       NOT NULL REFERENCES inspection(id),
    criterion_result_id  bigint,
    file_key             varchar(255) NOT NULL,
    file_sha256          char(64)     NOT NULL,
    mime_type            varchar(30)  NOT NULL DEFAULT 'image/jpeg',
    size_bytes           integer      NOT NULL,
    taken_at             timestamptz  NOT NULL,
    taken_by             bigint       NOT NULL REFERENCES account(id),
    client_uuid          uuid,
    CONSTRAINT fk_photo_criterion FOREIGN KEY (criterion_result_id, inspection_id) REFERENCES criterion_result (id, inspection_id),
    CONSTRAINT uq_photo_file UNIQUE (file_key),
    CONSTRAINT uq_photo_client UNIQUE (client_uuid),
    CONSTRAINT ck_photo_size CHECK (size_bytes > 0 AND size_bytes <= 1048576),
    CONSTRAINT ck_photo_mime CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp'))
);
CREATE INDEX ix_photo_inspection ON inspection_photo (inspection_id);

-- =====================================================================
-- D8. VƯỚNG MẮC
-- =====================================================================

CREATE TABLE issue (
    id                    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    task_id               bigint       NOT NULL REFERENCES task(id),
    crew_id               bigint       REFERENCES crew(id),
    category              varchar(20)  NOT NULL,
    level                 varchar(12)  NOT NULL,
    content               text         NOT NULL,
    is_blocking           boolean      NOT NULL DEFAULT false,
    checklist_item_id     bigint       REFERENCES checklist_item(id),
    inspection_id         bigint       REFERENCES inspection(id),
    reporter_id           bigint       NOT NULL REFERENCES account(id),
    handler_id            bigint       NOT NULL REFERENCES account(id),
    handler_since         timestamptz  NOT NULL DEFAULT now(),
    escalation_count      smallint     NOT NULL DEFAULT 0,
    external_cause        boolean,
    external_cause_by     bigint       REFERENCES account(id),
    external_cause_at     timestamptz,
    status                varchar(12)  NOT NULL DEFAULT 'NEW',
    resolution            text,
    recorded_at           timestamptz  NOT NULL,
    received_at           timestamptz  NOT NULL DEFAULT now(),
    accepted_at           timestamptz,
    resolved_at           timestamptz,
    closed_at             timestamptz,
    client_uuid           uuid,
    CONSTRAINT uq_issue_client UNIQUE (client_uuid),
    CONSTRAINT ck_issue_category CHECK (category IN ('MATERIAL', 'SITE', 'LABOR', 'WEATHER', 'EQUIPMENT', 'DRAWING',
                                                     'OTHER_CONTRACTOR', 'SAFETY', 'OTHER')),
    CONSTRAINT ck_issue_level CHECK (level IN ('CREW', 'COORDINATION', 'PROJECT')),
    CONSTRAINT ck_issue_status CHECK (status IN ('NEW', 'IN_PROGRESS', 'RESOLVED', 'CLOSED')),
    CONSTRAINT ck_issue_content CHECK (btrim(content) <> ''),
    CONSTRAINT ck_issue_crew_level CHECK (level <> 'CREW' OR crew_id IS NOT NULL),
    CONSTRAINT ck_issue_resolution CHECK (status NOT IN ('RESOLVED', 'CLOSED') OR btrim(coalesce(resolution, '')) <> ''),
    CONSTRAINT ck_issue_external CHECK ((external_cause IS NULL) = (external_cause_by IS NULL) AND (external_cause_by IS NULL) = (external_cause_at IS NULL)),
    CONSTRAINT ck_issue_external_insp CHECK (external_cause IS NULL OR inspection_id IS NOT NULL),
    CONSTRAINT ck_issue_closed CHECK ((status = 'CLOSED') = (closed_at IS NOT NULL)),
    CONSTRAINT ck_issue_escalation CHECK (escalation_count >= 0)
);
CREATE INDEX ix_issue_task ON issue (task_id, status);
CREATE INDEX ix_issue_handler ON issue (handler_id, status) WHERE status <> 'CLOSED';
CREATE INDEX ix_issue_open ON issue (handler_since) WHERE status <> 'CLOSED';
CREATE INDEX ix_issue_inspection ON issue (inspection_id) WHERE inspection_id IS NOT NULL;

-- =====================================================================
-- D9. THÔNG BÁO
-- =====================================================================

CREATE TABLE notification (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    recipient_id  bigint       NOT NULL REFERENCES account(id),
    project_id    bigint       REFERENCES project(id),
    event_code    varchar(40)  NOT NULL,
    object_type   varchar(30)  NOT NULL,
    object_id     bigint       NOT NULL,
    content       varchar(500) NOT NULL,
    needs_push    boolean      NOT NULL DEFAULT false,
    pushed_at     timestamptz,
    push_error    varchar(255),
    read_at       timestamptz,
    created_at    timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT ck_notification_push CHECK (needs_push OR (pushed_at IS NULL AND push_error IS NULL))
);
CREATE INDEX ix_notification_recipient ON notification (recipient_id, created_at DESC);
CREATE INDEX ix_notification_unread ON notification (recipient_id) WHERE read_at IS NULL;
CREATE INDEX ix_notification_push ON notification (created_at) WHERE needs_push AND pushed_at IS NULL AND push_error IS NULL;

-- =====================================================================
-- D10. NHẬT KÝ TRUY VẾT
-- =====================================================================

CREATE TABLE audit_log (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    occurred_at  timestamptz  NOT NULL DEFAULT now(),
    device_time  timestamptz,
    actor_id     bigint       REFERENCES account(id),
    actor_role   varchar(20),
    action       varchar(30)  NOT NULL,
    object_type  varchar(40)  NOT NULL,
    object_id    text         NOT NULL,
    project_id   bigint,
    old_values   jsonb,
    new_values   jsonb,
    reason       text,
    client_uuid  uuid
);
CREATE INDEX ix_audit_object ON audit_log (object_type, object_id, occurred_at);
CREATE INDEX ix_audit_project ON audit_log (project_id, occurred_at) WHERE project_id IS NOT NULL;
CREATE INDEX ix_audit_actor ON audit_log (actor_id, occurred_at);

-- =====================================================================
-- HÀM DÙNG CHUNG
-- =====================================================================

CREATE FUNCTION vn_today() RETURNS date
LANGUAGE sql STABLE AS $$ SELECT (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date $$;

CREATE FUNCTION app_actor() RETURNS bigint
LANGUAGE sql STABLE AS $$ SELECT app_setting('app.actor_id')::bigint $$;

CREATE FUNCTION fail(p_rule text, p_message text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION '[%] %', p_rule, p_message USING ERRCODE = 'check_violation';
END $$;

CREATE FUNCTION fn_touch_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END $$;

CREATE TRIGGER trg_account_touch BEFORE UPDATE ON account FOR EACH ROW EXECUTE FUNCTION fn_touch_updated_at();
CREATE TRIGGER trg_task_touch BEFORE UPDATE ON task FOR EACH ROW EXECUTE FUNCTION fn_touch_updated_at();

-- ---------------------------------------------------------------------
-- Bảng chỉ thêm (NFR-16, RL-10, FR-27, FR-52): cấm sửa, xóa
-- ---------------------------------------------------------------------
CREATE FUNCTION fn_append_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    -- ngoại lệ duy nhất: xóa Công việc chưa từng giao (FR-16) kéo theo dòng lịch sử lập
    IF TG_OP = 'DELETE' AND TG_TABLE_NAME = 'task_status_history' THEN
        IF NOT EXISTS (SELECT 1 FROM task WHERE id = (to_jsonb(OLD) ->> 'task_id')::bigint) THEN
            RETURN OLD;
        END IF;
    END IF;
    RAISE EXCEPTION '[NFR-16] Bảng % chỉ được thêm, không được sửa hoặc xóa', TG_TABLE_NAME
        USING ERRCODE = 'insufficient_privilege';
END $$;

DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['inspection', 'criterion_result', 'inspection_photo', 'daily_log',
                             'progress_update', 'task_status_history', 'audit_log']
    LOOP
        EXECUTE format('CREATE TRIGGER trg_%s_append_only BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION fn_append_only()', t, t);
        EXECUTE format('CREATE TRIGGER trg_%s_no_truncate BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION fn_append_only()', t, t);
    END LOOP;
END $$;

-- ---------------------------------------------------------------------
-- Nhật ký truy vết tự động (FR-52, DATA-32)
-- ---------------------------------------------------------------------
CREATE FUNCTION fn_audit() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    v_old_full jsonb;
    v_new_full jsonb;
    v_old      jsonb;
    v_new      jsonb;
    v_key      text;
    v_id       text := '';
    v_project  bigint;
    v_sep      text := '';
BEGIN
    IF TG_OP <> 'INSERT' THEN v_old_full := to_jsonb(OLD); END IF;
    IF TG_OP <> 'DELETE' THEN v_new_full := to_jsonb(NEW); END IF;

    IF TG_OP = 'UPDATE' THEN
        SELECT jsonb_object_agg(o.key, o.value) INTO v_old
          FROM jsonb_each(v_old_full) o WHERE v_new_full -> o.key IS DISTINCT FROM o.value AND o.key <> 'updated_at';
        SELECT jsonb_object_agg(n.key, n.value) INTO v_new
          FROM jsonb_each(v_new_full) n WHERE v_old_full -> n.key IS DISTINCT FROM n.value AND n.key <> 'updated_at';
        IF v_new IS NULL THEN RETURN NULL; END IF;
    ELSE
        v_old := v_old_full;
        v_new := v_new_full;
    END IF;

    -- không ghi nội dung mật khẩu, mã phiên (FR-03, FR-52)
    IF v_new ? 'password_hash' AND TG_OP = 'UPDATE' THEN
        v_new := (v_new - 'password_hash') || '{"password_changed": true}';
        v_old := v_old - 'password_hash';
    END IF;
    v_old := v_old - 'password_hash';
    v_new := v_new - 'password_hash';

    FOREACH v_key IN ARRAY CASE WHEN TG_NARGS > 0 THEN TG_ARGV ELSE ARRAY['id'] END LOOP
        v_id := v_id || v_sep || coalesce(v_new_full ->> v_key, v_old_full ->> v_key);
        v_sep := '/';
    END LOOP;

    v_project := coalesce(v_new_full ->> 'project_id', v_old_full ->> 'project_id')::bigint;
    IF v_project IS NULL AND TG_TABLE_NAME = 'project' THEN
        v_project := coalesce(v_new_full ->> 'id', v_old_full ->> 'id')::bigint;
    ELSIF v_project IS NULL AND coalesce(v_new_full, v_old_full) ? 'task_id' THEN
        SELECT t.project_id INTO v_project FROM task t
         WHERE t.id = coalesce(v_new_full ->> 'task_id', v_old_full ->> 'task_id')::bigint;
    END IF;

    INSERT INTO audit_log (device_time, actor_id, actor_role, action, object_type, object_id, project_id,
                           old_values, new_values, reason, client_uuid)
    VALUES (app_setting('app.device_time')::timestamptz, app_actor(), app_setting('app.actor_role'),
            coalesce(app_setting('app.action'), TG_OP), TG_TABLE_NAME, v_id, v_project,
            v_old, v_new, app_setting('app.reason'), app_setting('app.client_uuid')::uuid);
    RETURN NULL;
END $$;

DO $$
DECLARE r record;
BEGIN
    FOR r IN SELECT * FROM (VALUES
        ('account', NULL), ('trade', NULL), ('crew', NULL), ('crew_member', NULL),
        ('project', NULL), ('project_threshold', 'project_id'), ('project_section', NULL), ('area', NULL),
        ('project_member', NULL), ('area_assignment', NULL), ('project_crew', NULL),
        ('work_type', NULL), ('catalog_version', NULL), ('checklist_item', NULL), ('inspection_point', NULL),
        ('inspection_criterion', NULL), ('task', NULL), ('task_predecessor', 'task_id,predecessor_id'),
        ('crew_assignment', NULL), ('checklist_result', NULL), ('progress_update', NULL), ('daily_log', NULL),
        ('crew_report', NULL), ('review_request', NULL), ('start_exception', NULL), ('start_exception_item', NULL),
        ('inspection_request', NULL), ('inspection', NULL), ('criterion_result', NULL), ('inspection_photo', NULL),
        ('issue', NULL)) AS v(tbl, keys)
    LOOP
        EXECUTE format('CREATE TRIGGER trg_%s_audit AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION fn_audit(%s)',
                       r.tbl, r.tbl,
                       coalesce((SELECT string_agg(quote_literal(k), ',') FROM unnest(string_to_array(r.keys, ',')) k), ''));
    END LOOP;
END $$;

-- =====================================================================
-- RÀNG BUỘC NGHIỆP VỤ
-- =====================================================================

-- ---------------------------------------------------------------------
-- Tài khoản: khóa tài khoản kết thúc mọi phiên đang mở (FR-02, NFR-14)
-- ---------------------------------------------------------------------
CREATE FUNCTION fn_account_lock() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.status = 'LOCKED' AND OLD.status = 'ACTIVE' THEN
        UPDATE auth_session SET ended_at = now(), end_reason = 'ACCOUNT_LOCKED'
         WHERE account_id = NEW.id AND ended_at IS NULL;
    END IF;
    RETURN NULL;
END $$;
CREATE TRIGGER trg_account_lock AFTER UPDATE OF status ON account FOR EACH ROW EXECUTE FUNCTION fn_account_lock();

-- ---------------------------------------------------------------------
-- Tổ: Tổ trưởng là tài khoản Hoạt động; Tổ Hoạt động có đúng một Tổ trưởng hiệu lực (RL-03, FR-05, FR-07)
-- ---------------------------------------------------------------------
CREATE FUNCTION fn_crew_member_before() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.role = 'LEADER' AND NEW.valid_to IS NULL
       AND (TG_OP = 'INSERT' OR OLD.account_id IS DISTINCT FROM NEW.account_id)
       AND NOT EXISTS (SELECT 1 FROM account a WHERE a.id = NEW.account_id AND a.status = 'ACTIVE') THEN
        PERFORM fail('FR-07', 'Tổ trưởng phải là tài khoản đang Hoạt động');
    END IF;
    IF TG_OP = 'UPDATE' AND (NEW.crew_id <> OLD.crew_id OR NEW.role <> OLD.role) THEN
        PERFORM fail('RL-03', 'Không đổi Tổ hoặc vai trò của một dòng thành viên; kết thúc dòng cũ và thêm dòng mới');
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_crew_member_before BEFORE INSERT OR UPDATE ON crew_member FOR EACH ROW EXECUTE FUNCTION fn_crew_member_before();

CREATE FUNCTION fn_crew_member_no_delete() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM fail('RL-19', format('Không xóa dữ liệu %s', TG_TABLE_NAME));
    RETURN NULL;
END $$;

DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['account', 'crew', 'crew_member', 'project', 'project_member', 'area_assignment',
                             'project_crew', 'crew_assignment', 'review_request', 'start_exception', 'start_exception_item',
                             'inspection_request', 'issue', 'crew_report', 'checklist_result']
    LOOP
        EXECUTE format('CREATE TRIGGER trg_%s_no_delete BEFORE DELETE ON %I FOR EACH ROW EXECUTE FUNCTION fn_crew_member_no_delete()', t, t);
    END LOOP;
END $$;
ALTER FUNCTION fn_crew_member_no_delete() RENAME TO fn_no_delete;

CREATE FUNCTION fn_crew_leader_check() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    v_crew bigint := (to_jsonb(NEW) ->> CASE TG_TABLE_NAME WHEN 'crew' THEN 'id' ELSE 'crew_id' END)::bigint;
    v_cnt  int;
BEGIN
    IF EXISTS (SELECT 1 FROM crew c WHERE c.id = v_crew AND c.status = 'ACTIVE') THEN
        SELECT count(*) INTO v_cnt FROM crew_member m
         WHERE m.crew_id = v_crew AND m.role = 'LEADER' AND m.valid_to IS NULL;
        IF v_cnt <> 1 THEN
            PERFORM fail('RL-03', format('Tổ đang Hoạt động phải có đúng một Tổ trưởng hiệu lực (hiện có %s)', v_cnt));
        END IF;
    END IF;
    RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER trg_crew_leader_check AFTER INSERT OR UPDATE ON crew_member
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fn_crew_leader_check();
CREATE CONSTRAINT TRIGGER trg_crew_leader_check AFTER INSERT OR UPDATE ON crew
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fn_crew_leader_check();

-- Ngừng hoạt động Tổ chỉ khi mọi Công việc của Tổ đã Hoàn tất hoặc Đã hủy (FR-05)
CREATE FUNCTION fn_crew_status() RETURNS trigger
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
    RETURN NEW;
END $$;
CREATE TRIGGER trg_crew_status BEFORE UPDATE OF status ON crew FOR EACH ROW EXECUTE FUNCTION fn_crew_status();

-- ---------------------------------------------------------------------
-- Dự án: chuyển trạng thái (FR-09)
-- ---------------------------------------------------------------------
CREATE FUNCTION fn_project_status() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE v_open_tasks int; v_open_issues int;
BEGIN
    IF NEW.status = OLD.status THEN RETURN NEW; END IF;
    IF NOT ((OLD.status, NEW.status) IN (('PREPARING', 'ACTIVE'), ('ACTIVE', 'SUSPENDED'), ('SUSPENDED', 'ACTIVE'),
                                         ('ACTIVE', 'CLOSED'), ('SUSPENDED', 'CLOSED'), ('CLOSED', 'ACTIVE'))) THEN
        PERFORM fail('FR-09', format('Không chuyển dự án từ %s sang %s', OLD.status, NEW.status));
    END IF;
    IF OLD.status IN ('ACTIVE', 'CLOSED') AND app_setting('app.reason') IS NULL THEN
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
CREATE TRIGGER trg_project_status BEFORE UPDATE OF status ON project FOR EACH ROW EXECUTE FUNCTION fn_project_status();

-- Thành viên dự án: tài khoản Hoạt động; dự án luôn còn Quản lý dự án, dự án Đang thực hiện còn QC (FR-11)
CREATE FUNCTION fn_member_before() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' AND NOT EXISTS (SELECT 1 FROM account a WHERE a.id = NEW.account_id AND a.status = 'ACTIVE') THEN
        PERFORM fail('FR-11', 'Tài khoản phải đang Hoạt động');
    END IF;
    IF TG_OP = 'UPDATE' AND (NEW.project_id <> OLD.project_id OR NEW.account_id <> OLD.account_id OR NEW.role <> OLD.role) THEN
        PERFORM fail('RL-19', 'Không sửa dự án, tài khoản, vai trò của dòng thành viên; kết thúc dòng và thêm dòng mới');
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_member_before BEFORE INSERT OR UPDATE ON project_member FOR EACH ROW EXECUTE FUNCTION fn_member_before();

CREATE FUNCTION fn_member_check() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE v_status text;
BEGIN
    SELECT status INTO v_status FROM project WHERE id = NEW.project_id;
    IF NOT EXISTS (SELECT 1 FROM project_member WHERE project_id = NEW.project_id
                    AND role = 'PROJECT_MANAGER' AND valid_to IS NULL) THEN
        PERFORM fail('FR-11', 'Dự án phải còn ít nhất một Quản lý dự án hiệu lực');
    END IF;
    IF v_status = 'ACTIVE' AND NOT EXISTS (SELECT 1 FROM project_member WHERE project_id = NEW.project_id
                                            AND role = 'QC' AND valid_to IS NULL) THEN
        PERFORM fail('FR-11', 'Dự án Đang thực hiện phải còn ít nhất một QC hiệu lực');
    END IF;
    RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER trg_member_check AFTER INSERT OR UPDATE ON project_member
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fn_member_check();

-- Khu vực phụ trách chỉ gán cho Điều phối viên (DATA-08)
CREATE FUNCTION fn_area_assignment_before() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM project_member m WHERE m.id = NEW.member_id AND m.role = 'COORDINATOR'
                     AND (m.valid_to IS NULL OR NEW.valid_to IS NOT NULL)) THEN
        PERFORM fail('FR-11', 'Khu vực phụ trách chỉ gán cho Điều phối viên còn hiệu lực');
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_area_assignment_before BEFORE INSERT ON area_assignment FOR EACH ROW EXECUTE FUNCTION fn_area_assignment_before();

-- Chọn Tổ vào dự án: Tổ Hoạt động (FR-12); rút Tổ khi mọi Công việc của Tổ trong dự án đã Hoàn tất hoặc Đã hủy
CREATE FUNCTION fn_project_crew() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE v_open int;
BEGIN
    IF TG_OP = 'INSERT' AND NOT EXISTS (SELECT 1 FROM crew WHERE id = NEW.crew_id AND status = 'ACTIVE') THEN
        PERFORM fail('FR-12', 'Chỉ chọn được Tổ đang Hoạt động');
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.left_on IS NOT NULL AND OLD.left_on IS NULL THEN
        SELECT count(*) INTO v_open FROM crew_assignment a JOIN task t ON t.id = a.task_id
         WHERE a.crew_id = NEW.crew_id AND t.project_id = NEW.project_id AND a.revoked_at IS NULL
           AND t.status NOT IN ('COMPLETED', 'CANCELLED');
        IF v_open > 0 THEN
            PERFORM fail('FR-12', format('Tổ còn %s Công việc chưa Hoàn tất hoặc Đã hủy trong dự án', v_open));
        END IF;
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_project_crew BEFORE INSERT OR UPDATE ON project_crew FOR EACH ROW EXECUTE FUNCTION fn_project_crew();

-- ---------------------------------------------------------------------
-- Danh mục chất lượng: phiên bản đã gửi hoặc ban hành không sửa (RL-06, FR-14)
-- ---------------------------------------------------------------------
CREATE FUNCTION fn_catalog_child_lock() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE v_version bigint; v_status text;
BEGIN
    IF TG_TABLE_NAME = 'inspection_criterion' THEN
        SELECT p.version_id INTO v_version FROM inspection_point p
         WHERE p.id = CASE WHEN TG_OP = 'DELETE' THEN OLD.point_id ELSE NEW.point_id END;
    ELSE
        v_version := CASE WHEN TG_OP = 'DELETE' THEN OLD.version_id ELSE NEW.version_id END;
    END IF;
    SELECT status INTO v_status FROM catalog_version WHERE id = v_version;
    IF v_status IS NOT NULL AND v_status <> 'DRAFT' THEN
        PERFORM fail('RL-06', 'Chỉ sửa được danh mục ở phiên bản Nháp');
    END IF;
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER trg_checklist_item_lock BEFORE INSERT OR UPDATE OR DELETE ON checklist_item
    FOR EACH ROW EXECUTE FUNCTION fn_catalog_child_lock();
CREATE TRIGGER trg_point_lock BEFORE INSERT OR UPDATE OR DELETE ON inspection_point
    FOR EACH ROW EXECUTE FUNCTION fn_catalog_child_lock();
CREATE TRIGGER trg_criterion_lock BEFORE INSERT OR UPDATE OR DELETE ON inspection_criterion
    FOR EACH ROW EXECUTE FUNCTION fn_catalog_child_lock();

CREATE FUNCTION fn_catalog_version() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE v_missing int;
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF OLD.status <> 'DRAFT' THEN PERFORM fail('RL-06', 'Chỉ xóa được phiên bản Nháp'); END IF;
        RETURN OLD;
    END IF;
    IF TG_OP = 'INSERT' THEN
        IF NEW.status <> 'DRAFT' THEN PERFORM fail('FR-14', 'Phiên bản mới phải ở trạng thái Nháp'); END IF;
        RETURN NEW;
    END IF;
    IF OLD.status <> 'DRAFT' AND (NEW.work_type_id, NEW.version_no, NEW.drafted_by, NEW.change_note)
                                 IS DISTINCT FROM (OLD.work_type_id, OLD.version_no, OLD.drafted_by, OLD.change_note) THEN
        PERFORM fail('RL-06', 'Phiên bản đã gửi hoặc ban hành không sửa nội dung');
    END IF;
    IF NEW.status = OLD.status THEN RETURN NEW; END IF;
    IF (OLD.status, NEW.status) = ('DRAFT', 'PENDING') THEN
        IF NOT EXISTS (SELECT 1 FROM inspection_point WHERE version_id = NEW.id AND timing = 'AFTER') THEN
            PERFORM fail('FR-14', 'Danh mục phải có ít nhất một mốc kiểm sau thi công');
        END IF;
        SELECT count(*) INTO v_missing FROM inspection_point p
         WHERE p.version_id = NEW.id AND NOT EXISTS (SELECT 1 FROM inspection_criterion c WHERE c.point_id = p.id);
        IF v_missing > 0 THEN
            PERFORM fail('FR-14', format('Còn %s mốc kiểm chưa có tiêu chí', v_missing));
        END IF;
        NEW.submitted_at := now();
    ELSIF (OLD.status, NEW.status) = ('PENDING', 'DRAFT') THEN
        IF NEW.return_reason IS NULL THEN PERFORM fail('FR-14', 'Trả về phải có lý do'); END IF;
    ELSIF (OLD.status, NEW.status) = ('PENDING', 'EFFECTIVE') THEN
        UPDATE catalog_version SET status = 'SUPERSEDED'
         WHERE work_type_id = NEW.work_type_id AND status = 'EFFECTIVE' AND id <> NEW.id;
    ELSIF (OLD.status, NEW.status) <> ('EFFECTIVE', 'SUPERSEDED') THEN
        PERFORM fail('FR-14', format('Không chuyển phiên bản từ %s sang %s', OLD.status, NEW.status));
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_catalog_version BEFORE INSERT OR UPDATE OR DELETE ON catalog_version
    FOR EACH ROW EXECUTE FUNCTION fn_catalog_version();

-- ---------------------------------------------------------------------
-- Công việc: điều kiện Bắt đầu (FR-25; RL-07, RL-08, CT-03)
-- ---------------------------------------------------------------------
CREATE FUNCTION start_blockers(p_task bigint)
RETURNS TABLE (kind text, ref_id bigint, description text)
LANGUAGE sql STABLE AS $$
    WITH t AS (
        SELECT tk.id, tk.catalog_version_id, a.id AS assignment_id
          FROM task tk LEFT JOIN crew_assignment a ON a.task_id = tk.id AND a.revoked_at IS NULL
         WHERE tk.id = p_task
    )
    -- mục bắt buộc chưa Đạt và chưa được miễn
    SELECT 'CHECKLIST', ci.id, ci.content
      FROM t JOIN checklist_item ci ON ci.version_id = t.catalog_version_id AND ci.is_mandatory
      LEFT JOIN checklist_result cr ON cr.task_id = t.id AND cr.checklist_item_id = ci.id
      LEFT JOIN start_exception ex ON ex.id = cr.waived_by_exception_id
                                  AND ex.status = 'APPROVED' AND ex.assignment_id = t.assignment_id
     WHERE coalesce(cr.result, 'NOT_PASS') <> 'PASS'
       AND (ex.id IS NULL OR ci.item_group = 'SAFETY')
    UNION ALL
    -- việc tiền nhiệm chưa Hoàn tất, chưa được miễn, hoặc được miễn nhưng đang Yêu cầu làm lại
    SELECT 'PREDECESSOR', p.id, p.code || ' ' || p.name
      FROM t JOIN task_predecessor tp ON tp.task_id = t.id
      JOIN task p ON p.id = tp.predecessor_id
     WHERE p.status <> 'COMPLETED'
       AND (p.status IN ('REWORK_REQUIRED', 'CANCELLED')
            OR NOT EXISTS (SELECT 1 FROM start_exception ex JOIN start_exception_item ei ON ei.exception_id = ex.id
                            WHERE ex.task_id = t.id AND ex.status = 'APPROVED' AND ex.assignment_id = t.assignment_id
                              AND ei.predecessor_task_id = p.id))
    UNION ALL
    -- mốc kiểm trước thi công có kết quả mới nhất chưa là Đạt
    SELECT 'BEFORE_POINT', ip.id, ip.name
      FROM t JOIN inspection_point ip ON ip.version_id = t.catalog_version_id AND ip.timing = 'BEFORE'
     WHERE coalesce((SELECT i.conclusion FROM inspection i
                      WHERE i.task_id = t.id AND i.inspection_point_id = ip.id
                      ORDER BY i.recorded_at DESC, i.id DESC LIMIT 1), 'NONE') <> 'PASS'
$$;

-- Điều kiện xác nhận Hoàn tất (FR-42; RL-05, RL-17)
CREATE FUNCTION complete_blockers(p_task bigint, p_actor bigint)
RETURNS TABLE (kind text, ref_id bigint, description text)
LANGUAGE sql STABLE AS $$
    SELECT 'OPEN_ISSUE', i.id, i.content FROM issue i WHERE i.task_id = p_task AND i.status <> 'CLOSED'
    UNION ALL
    SELECT 'SUPPLEMENTARY_REQUEST', r.id, 'Yêu cầu kiểm bổ sung chưa có kết quả'
      FROM inspection_request r WHERE r.task_id = p_task AND r.is_supplementary AND r.status IN ('WAITING', 'ON_HOLD')
    UNION ALL
    SELECT 'SELF_CONFIRM', p_actor, 'Người xác nhận đang là Tổ trưởng của Tổ thực hiện'
      FROM crew_assignment a JOIN crew_member m ON m.crew_id = a.crew_id AND m.role = 'LEADER' AND m.valid_to IS NULL
     WHERE a.task_id = p_task AND a.revoked_at IS NULL AND m.account_id = p_actor
$$;

-- Điều kiện chuyển Đạt: mọi mốc sau thi công có kết quả mới nhất là Đạt, không còn mốc chờ kiểm (bảng 3.6.1 dòng 8)
CREATE FUNCTION pass_blockers(p_task bigint)
RETURNS TABLE (kind text, ref_id bigint, description text)
LANGUAGE sql STABLE AS $$
    SELECT 'AFTER_POINT', ip.id, ip.name
      FROM task t JOIN inspection_point ip ON ip.version_id = t.catalog_version_id AND ip.timing = 'AFTER'
     WHERE t.id = p_task
       AND (coalesce((SELECT i.conclusion FROM inspection i
                       WHERE i.task_id = t.id AND i.inspection_point_id = ip.id
                       ORDER BY i.recorded_at DESC, i.id DESC LIMIT 1), 'NONE') <> 'PASS'
            OR EXISTS (SELECT 1 FROM inspection_request r WHERE r.task_id = t.id AND r.inspection_point_id = ip.id
                          AND r.status IN ('WAITING', 'ON_HOLD')))
$$;

-- ---------------------------------------------------------------------
-- Công việc: chuyển trạng thái theo bảng 3.6.1, ghi lịch sử (DATA-30)
-- ---------------------------------------------------------------------
CREATE FUNCTION fn_task_status_before() RETURNS trigger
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
        RETURN NEW;
    END IF;

    IF (NEW.project_id, NEW.area_id, NEW.work_type_id, NEW.catalog_version_id)
       IS DISTINCT FROM (OLD.project_id, OLD.area_id, OLD.work_type_id, OLD.catalog_version_id)
       AND EXISTS (SELECT 1 FROM crew_assignment WHERE task_id = OLD.id) THEN
        PERFORM fail('FR-34', 'Không đổi khu vực, Loại công việc sau khi đã giao; cần đổi thì hủy và lập Công việc mới');
    END IF;
    IF NEW.status IN ('COMPLETED', 'CANCELLED') AND OLD.status = NEW.status
       AND (NEW.planned_start_date, NEW.due_date, NEW.description, NEW.planned_quantity, NEW.technical_requirements, NEW.reference_documents)
           IS DISTINCT FROM (OLD.planned_start_date, OLD.due_date, OLD.description, OLD.planned_quantity, OLD.technical_requirements, OLD.reference_documents) THEN
        PERFORM fail('FR-34', 'Không điều chỉnh Công việc đã Hoàn tất hoặc Đã hủy');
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
    WHEN 'CONFIRM_COMPLETE' THEN
        SELECT string_agg(kind || ': ' || description, '; ') INTO v_list FROM complete_blockers(NEW.id, app_actor());
        IF v_list IS NOT NULL THEN PERFORM fail('RL-17', 'Chưa xác nhận Hoàn tất được – ' || v_list); END IF;
    WHEN 'WITHDRAW_DONE' THEN
        SELECT * INTO v_last FROM task_status_history
         WHERE task_id = NEW.id AND to_status = 'CONSTRUCTION_DONE' ORDER BY id DESC LIMIT 1;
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
CREATE TRIGGER trg_task_status_before BEFORE INSERT OR UPDATE ON task FOR EACH ROW EXECUTE FUNCTION fn_task_status_before();

CREATE FUNCTION fn_task_status_after() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    v_action text := coalesce(app_setting('app.action'), 'CREATE');
    v_rule   smallint;
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.status = OLD.status THEN RETURN NULL; END IF;
    IF TG_OP = 'INSERT' THEN v_action := 'CREATE'; END IF;
    SELECT rule_no INTO v_rule FROM task_transition_rule
     WHERE from_status IS NOT DISTINCT FROM (CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE OLD.status END)
       AND action = v_action AND to_status = NEW.status;
    INSERT INTO task_status_history (task_id, rule_no, action, from_status, to_status, changed_by, device_time,
                                     reason, inspection_id, client_uuid)
    VALUES (NEW.id, v_rule, v_action, CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE OLD.status END, NEW.status,
            coalesce(app_actor(), NEW.created_by), app_setting('app.device_time')::timestamptz,
            app_setting('app.reason'), app_setting('app.inspection_id')::bigint,
            CASE WHEN TG_OP = 'UPDATE' THEN app_setting('app.client_uuid')::uuid END);
    RETURN NULL;
END $$;
CREATE TRIGGER trg_task_status_after AFTER INSERT OR UPDATE OF status ON task FOR EACH ROW EXECUTE FUNCTION fn_task_status_after();

-- Chỉ xóa Công việc Chưa phân tổ chưa từng giao (FR-16)
CREATE FUNCTION fn_task_delete() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.status <> 'UNASSIGNED' OR EXISTS (SELECT 1 FROM crew_assignment WHERE task_id = OLD.id) THEN
        PERFORM fail('FR-16', 'Chỉ xóa được Công việc Chưa phân tổ chưa từng giao; Công việc đã giao thì hủy');
    END IF;
    RETURN OLD;
END $$;
CREATE TRIGGER trg_task_delete BEFORE DELETE ON task FOR EACH ROW EXECUTE FUNCTION fn_task_delete();

-- ---------------------------------------------------------------------
-- Việc tiền nhiệm: không tạo vòng, chỉ đổi khi Công việc chưa Đang thực hiện (FR-17)
-- ---------------------------------------------------------------------
CREATE FUNCTION fn_predecessor() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    v_task   bigint := CASE WHEN TG_OP = 'DELETE' THEN OLD.task_id ELSE NEW.task_id END;
    v_status text;
    v_path   text;
BEGIN
    SELECT status INTO v_status FROM task WHERE id = v_task;
    IF v_status IS NULL THEN RETURN OLD; END IF;              -- Công việc đang bị xóa (FR-16)
    IF v_status NOT IN ('UNASSIGNED', 'AWAITING_ACCEPTANCE', 'ACCEPTED') THEN
        PERFORM fail('FR-17', 'Chỉ thêm, bớt việc tiền nhiệm khi Công việc chưa Đang thực hiện');
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    IF EXISTS (SELECT 1 FROM task WHERE id = NEW.predecessor_id AND status = 'CANCELLED') THEN
        PERFORM fail('FR-17', 'Không chọn việc tiền nhiệm Đã hủy');
    END IF;
    -- có đường chờ từ việc tiền nhiệm về chính Công việc thì thành vòng
    WITH RECURSIVE chain(id, path) AS (
        SELECT NEW.predecessor_id, ARRAY[NEW.task_id, NEW.predecessor_id]
        UNION ALL
        SELECT tp.predecessor_id, c.path || tp.predecessor_id
          FROM chain c JOIN task_predecessor tp ON tp.task_id = c.id
         WHERE NOT tp.predecessor_id = ANY (c.path[2:])
    )
    SELECT string_agg(t.code, ' → ' ORDER BY ord) INTO v_path
      FROM (SELECT path FROM chain WHERE id = NEW.task_id LIMIT 1) c,
           unnest(c.path) WITH ORDINALITY AS u(task_id, ord) JOIN task t ON t.id = u.task_id;
    IF v_path IS NOT NULL THEN
        PERFORM fail('FR-17', 'Khai báo tạo vòng chờ nhau: ' || v_path);
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_predecessor BEFORE INSERT OR DELETE ON task_predecessor FOR EACH ROW EXECUTE FUNCTION fn_predecessor();

-- ---------------------------------------------------------------------
-- Phân công Tổ: Tổ Hoạt động, đang thuộc dự án (FR-18); không sửa Tổ, Công việc của phân công
-- ---------------------------------------------------------------------
CREATE FUNCTION fn_assignment() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NOT EXISTS (SELECT 1 FROM task t JOIN project_crew pc ON pc.project_id = t.project_id
                         JOIN crew c ON c.id = pc.crew_id
                        WHERE t.id = NEW.task_id AND pc.crew_id = NEW.crew_id AND pc.left_on IS NULL AND c.status = 'ACTIVE') THEN
            PERFORM fail('FR-18', 'Tổ phải đang thuộc dự án và Hoạt động');
        END IF;
    ELSIF (NEW.task_id, NEW.crew_id, NEW.assigned_by, NEW.assigned_at) IS DISTINCT FROM
          (OLD.task_id, OLD.crew_id, OLD.assigned_by, OLD.assigned_at)
       OR (OLD.revoked_at IS NOT NULL AND (NEW.revoked_at, NEW.revoke_reason) IS DISTINCT FROM (OLD.revoked_at, OLD.revoke_reason)) THEN
        PERFORM fail('RL-14', 'Không sửa nội dung phân công đã ghi');
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_assignment BEFORE INSERT OR UPDATE ON crew_assignment FOR EACH ROW EXECUTE FUNCTION fn_assignment();

-- ---------------------------------------------------------------------
-- Yêu cầu xem xét (FR-20) và ngoại lệ điều kiện bắt đầu (FR-24; RL-07, RL-08, CT-03)
-- ---------------------------------------------------------------------
CREATE FUNCTION fn_review_request() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM task t JOIN crew_assignment a ON a.task_id = t.id AND a.revoked_at IS NULL
                    WHERE t.id = NEW.task_id AND a.id = NEW.assignment_id
                      AND t.status IN ('AWAITING_ACCEPTANCE', 'ACCEPTED', 'IN_PROGRESS', 'REWORK_REQUIRED')) THEN
        PERFORM fail('FR-20', 'Chỉ gửi yêu cầu xem xét cho Công việc đang giao cho Tổ, chưa Thi công xong');
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_review_request BEFORE INSERT ON review_request FOR EACH ROW EXECUTE FUNCTION fn_review_request();

CREATE FUNCTION fn_start_exception() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM task t JOIN crew_assignment a ON a.task_id = t.id AND a.revoked_at IS NULL
                    WHERE t.id = NEW.task_id AND a.id = NEW.assignment_id
                      AND t.status IN ('AWAITING_ACCEPTANCE', 'ACCEPTED')) THEN
        PERFORM fail('FR-24', 'Chỉ xin ngoại lệ khi Công việc ở Chờ Tổ trưởng tổ chức thực hiện hoặc Đã tiếp nhận');
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_start_exception BEFORE INSERT ON start_exception FOR EACH ROW EXECUTE FUNCTION fn_start_exception();

CREATE FUNCTION fn_start_exception_item() RETURNS trigger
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
CREATE TRIGGER trg_start_exception_item BEFORE INSERT ON start_exception_item FOR EACH ROW EXECUTE FUNCTION fn_start_exception_item();

-- ---------------------------------------------------------------------
-- Kết quả checklist (FR-22): miễn bằng ngoại lệ Đã duyệt; mục an toàn bắt buộc không có đường miễn
-- ---------------------------------------------------------------------
CREATE FUNCTION fn_checklist_result() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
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
CREATE TRIGGER trg_checklist_result BEFORE INSERT OR UPDATE ON checklist_result FOR EACH ROW EXECUTE FUNCTION fn_checklist_result();

-- ---------------------------------------------------------------------
-- Tiến độ (FR-26): áp dụng thì cập nhật bước và khối lượng cộng dồn trên Công việc
-- ---------------------------------------------------------------------
CREATE FUNCTION fn_progress_before() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.is_applied AND NOT EXISTS (SELECT 1 FROM task WHERE id = NEW.task_id
                                       AND status IN ('IN_PROGRESS', 'REWORK_REQUIRED')) THEN
        PERFORM fail('FR-26', 'Chỉ cập nhật tiến độ khi Công việc Đang thực hiện hoặc Yêu cầu làm lại');
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_progress_before BEFORE INSERT ON progress_update FOR EACH ROW EXECUTE FUNCTION fn_progress_before();

CREATE FUNCTION fn_progress_after() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.is_applied THEN
        UPDATE task SET progress_step = NEW.step,
                        cumulative_quantity = cumulative_quantity + coalesce(NEW.quantity_today, 0)
         WHERE id = NEW.task_id;
    END IF;
    RETURN NULL;
END $$;
CREATE TRIGGER trg_progress_after AFTER INSERT ON progress_update FOR EACH ROW EXECUTE FUNCTION fn_progress_after();

-- Nhật ký đính chính phải cùng Công việc (FR-27)
CREATE FUNCTION fn_daily_log() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.corrects_log_id IS NOT NULL AND NOT EXISTS
       (SELECT 1 FROM daily_log WHERE id = NEW.corrects_log_id AND task_id = NEW.task_id) THEN
        PERFORM fail('FR-27', 'Dòng đính chính phải thuộc cùng Công việc');
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_daily_log BEFORE INSERT ON daily_log FOR EACH ROW EXECUTE FUNCTION fn_daily_log();

-- ---------------------------------------------------------------------
-- Báo cáo cấp tổ (FR-41): gửi khi Công việc Đạt, số lần gửi tăng dần
-- ---------------------------------------------------------------------
CREATE FUNCTION fn_crew_report() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NOT EXISTS (SELECT 1 FROM task WHERE id = NEW.task_id AND status = 'PASSED') THEN
            PERFORM fail('RL-09', 'Chỉ gửi báo cáo cấp tổ khi Công việc Đạt');
        END IF;
        SELECT coalesce(max(submission_no), 0) + 1 INTO NEW.submission_no FROM crew_report WHERE task_id = NEW.task_id;
    ELSIF (NEW.task_id, NEW.submission_no, NEW.summary, NEW.has_backlog, NEW.backlog_note, NEW.submitted_by,
           NEW.submitted_at, NEW.is_proxy, NEW.proxy_reason)
          IS DISTINCT FROM (OLD.task_id, OLD.submission_no, OLD.summary, OLD.has_backlog, OLD.backlog_note, OLD.submitted_by,
                            OLD.submitted_at, OLD.is_proxy, OLD.proxy_reason) THEN
        PERFORM fail('FR-41', 'Mỗi lần gửi được giữ nguyên; bổ sung thì gửi lần mới');
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_crew_report BEFORE INSERT OR UPDATE ON crew_report FOR EACH ROW EXECUTE FUNCTION fn_crew_report();

-- ---------------------------------------------------------------------
-- Yêu cầu kiểm (FR-23, FR-28, FR-37, FR-42): loại yêu cầu khớp thời điểm của mốc
-- ---------------------------------------------------------------------
CREATE FUNCTION fn_inspection_request() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE v_timing text; v_status text;
BEGIN
    SELECT timing INTO v_timing FROM inspection_point WHERE id = NEW.inspection_point_id;
    IF (NEW.request_type = 'BEFORE') <> (v_timing = 'BEFORE') THEN
        PERFORM fail('FR-37', 'Loại yêu cầu kiểm không khớp thời điểm của mốc');
    END IF;
    IF NEW.request_type = 'BEFORE' THEN
        SELECT status INTO v_status FROM task WHERE id = NEW.task_id;
        IF v_status <> 'ACCEPTED' THEN
            PERFORM fail('FR-23', 'Chỉ yêu cầu kiểm mốc trước thi công khi Công việc Đã tiếp nhận');
        END IF;
        IF (SELECT i.conclusion FROM inspection i WHERE i.task_id = NEW.task_id AND i.inspection_point_id = NEW.inspection_point_id
             ORDER BY i.recorded_at DESC, i.id DESC LIMIT 1) = 'PASS' THEN
            PERFORM fail('FR-23', 'Mốc trước thi công đã Đạt');
        END IF;
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_inspection_request BEFORE INSERT ON inspection_request FOR EACH ROW EXECUTE FUNCTION fn_inspection_request();

-- ---------------------------------------------------------------------
-- Lần kiểm (FR-38; RL-05, RL-10, RL-11)
-- ---------------------------------------------------------------------
CREATE FUNCTION fn_inspection_before() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    -- RL-05: không tự kiểm việc của mình
    IF EXISTS (SELECT 1 FROM crew_member m WHERE m.crew_id = NEW.crew_id AND m.role = 'LEADER'
                 AND m.valid_to IS NULL AND m.account_id = NEW.inspector_id) THEN
        PERFORM fail('RL-05', 'Người kiểm đang là Tổ trưởng của Tổ thực hiện');
    END IF;
    -- RL-10: liên kết lần kiểm trước của cùng mốc
    SELECT i.id INTO NEW.previous_inspection_id FROM inspection i
     WHERE i.task_id = NEW.task_id AND i.inspection_point_id = NEW.inspection_point_id
     ORDER BY i.recorded_at DESC, i.id DESC LIMIT 1;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_inspection_before BEFORE INSERT ON inspection FOR EACH ROW EXECUTE FUNCTION fn_inspection_before();

CREATE FUNCTION fn_inspection_after() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    -- ghi nhận lần kiểm tạo trong giao dịch này; chỉ những lần kiểm này nhận thêm kết quả tiêu chí, ảnh
    PERFORM set_config('app.new_inspections', coalesce(app_setting('app.new_inspections'), '') || ',' || NEW.id || ',', true);
    UPDATE inspection_request SET status = 'INSPECTED', closed_at = now()
     WHERE id = NEW.request_id AND status IN ('WAITING', 'ON_HOLD');
    RETURN NULL;
END $$;
CREATE TRIGGER trg_inspection_after AFTER INSERT ON inspection FOR EACH ROW EXECUTE FUNCTION fn_inspection_after();

-- Kiểm khi kết thúc giao dịch: đủ mọi tiêu chí của mốc, kết luận khớp kết quả tiêu chí, Không đạt có ảnh
CREATE FUNCTION fn_inspection_complete() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE v_total int; v_done int; v_fail int; v_foreign int; v_photos int;
BEGIN
    SELECT count(*) INTO v_total FROM inspection_criterion WHERE point_id = NEW.inspection_point_id;
    SELECT count(*) FILTER (WHERE c.point_id = NEW.inspection_point_id),
           count(*) FILTER (WHERE c.point_id <> NEW.inspection_point_id),
           count(*) FILTER (WHERE r.result = 'FAIL')
      INTO v_done, v_foreign, v_fail
      FROM criterion_result r JOIN inspection_criterion c ON c.id = r.criterion_id
     WHERE r.inspection_id = NEW.id;
    SELECT count(*) INTO v_photos FROM inspection_photo WHERE inspection_id = NEW.id;
    IF v_foreign > 0 THEN PERFORM fail('FR-38', 'Có kết quả tiêu chí không thuộc mốc được kiểm'); END IF;
    IF v_done <> v_total THEN
        PERFORM fail('FR-38', format('Lần kiểm phải chấm đủ %s tiêu chí của mốc (mới có %s)', v_total, v_done));
    END IF;
    IF (v_fail > 0) <> (NEW.conclusion = 'FAIL') THEN
        PERFORM fail('FR-38', 'Kết luận phải là Không đạt khi có tiêu chí Không đạt, Đạt khi mọi tiêu chí Đạt');
    END IF;
    IF NEW.conclusion = 'FAIL' AND v_photos = 0 THEN
        PERFORM fail('RL-11', 'Lần kiểm Không đạt phải có ít nhất một ảnh');
    END IF;
    RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER trg_inspection_complete AFTER INSERT ON inspection
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fn_inspection_complete();

-- Kết quả tiêu chí và ảnh chỉ thêm trong giao dịch tạo lần kiểm; người chụp là người kiểm (RL-11)
CREATE FUNCTION fn_inspection_child() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE v_inspector bigint;
BEGIN
    SELECT i.inspector_id INTO v_inspector FROM inspection i WHERE i.id = NEW.inspection_id;
    IF position(',' || NEW.inspection_id || ',' IN coalesce(app_setting('app.new_inspections'), '')) = 0 THEN
        PERFORM fail('RL-10', 'Không bổ sung vào lần kiểm đã ghi; kiểm lại để tạo lần kiểm mới');
    END IF;
    IF TG_TABLE_NAME = 'inspection_photo' AND (to_jsonb(NEW) ->> 'taken_by')::bigint <> v_inspector THEN
        PERFORM fail('RL-11', 'Ảnh kiểm do chính QC ghi lần kiểm chụp');
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_criterion_result_child BEFORE INSERT ON criterion_result FOR EACH ROW EXECUTE FUNCTION fn_inspection_child();
CREATE TRIGGER trg_photo_child BEFORE INSERT ON inspection_photo FOR EACH ROW EXECUTE FUNCTION fn_inspection_child();

-- ---------------------------------------------------------------------
-- Vướng mắc: chuyển trạng thái theo bảng 3.6.2; thời điểm từng trạng thái (FR-29–FR-32)
-- ---------------------------------------------------------------------
CREATE FUNCTION fn_issue() RETURNS trigger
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
    IF NEW.level <> OLD.level AND NEW.level = 'CREW'
       AND NOT EXISTS (SELECT 1 FROM crew_assignment WHERE task_id = NEW.task_id AND revoked_at IS NULL) THEN
        PERFORM fail('FR-30', 'Công việc Chưa phân tổ không chuyển được về cấp Trong Tổ');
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
CREATE TRIGGER trg_issue BEFORE INSERT OR UPDATE ON issue FOR EACH ROW EXECUTE FUNCTION fn_issue();

-- =====================================================================
-- DỮ LIỆU THAM CHIẾU: QUY TẮC CHUYỂN TRẠNG THÁI CÔNG VIỆC (bảng 3.6.1)
-- =====================================================================
INSERT INTO task_transition_rule (rule_no, from_status, action, to_status, to_previous) VALUES
 (1,  NULL,                  'CREATE',           'UNASSIGNED',          false),
 (2,  'UNASSIGNED',          'ASSIGN',           'AWAITING_ACCEPTANCE', false),
 (3,  'AWAITING_ACCEPTANCE', 'ACCEPT',           'ACCEPTED',            false),
 (4,  'AWAITING_ACCEPTANCE', 'REVOKE',           'UNASSIGNED',          false),
 (4,  'ACCEPTED',            'REVOKE',           'UNASSIGNED',          false),
 (4,  'IN_PROGRESS',         'REVOKE',           'UNASSIGNED',          false),
 (4,  'REWORK_REQUIRED',     'REVOKE',           'UNASSIGNED',          false),
 (5,  'ACCEPTED',            'START',            'IN_PROGRESS',         false),
 (6,  'IN_PROGRESS',         'REPORT_DONE',      'CONSTRUCTION_DONE',   false),
 (7,  'CONSTRUCTION_DONE',   'WITHDRAW_DONE',    'IN_PROGRESS',         true),
 (7,  'CONSTRUCTION_DONE',   'WITHDRAW_DONE',    'REWORK_REQUIRED',     true),
 (8,  'CONSTRUCTION_DONE',   'INSPECT_PASS',     'PASSED',              false),
 (9,  'CONSTRUCTION_DONE',   'INSPECT_FAIL',     'REWORK_REQUIRED',     false),
 (9,  'PASSED',              'INSPECT_FAIL',     'REWORK_REQUIRED',     false),
 (9,  'CREW_REPORTED',       'INSPECT_FAIL',     'REWORK_REQUIRED',     false),
 (10, 'REWORK_REQUIRED',     'REPORT_FIXED',     'CONSTRUCTION_DONE',   false),
 (11, 'PASSED',              'SUBMIT_REPORT',    'CREW_REPORTED',       false),
 (12, 'CREW_REPORTED',       'REQUEST_REVISION', 'PASSED',              false),
 (13, 'CREW_REPORTED',       'CONFIRM_COMPLETE', 'COMPLETED',           false),
 (14, 'COMPLETED',           'REOPEN',           'CONSTRUCTION_DONE',   false),
 (15, 'AWAITING_ACCEPTANCE', 'SUSPEND',          'SUSPENDED',           false),
 (15, 'ACCEPTED',            'SUSPEND',          'SUSPENDED',           false),
 (15, 'IN_PROGRESS',         'SUSPEND',          'SUSPENDED',           false),
 (15, 'CONSTRUCTION_DONE',   'SUSPEND',          'SUSPENDED',           false),
 (15, 'REWORK_REQUIRED',     'SUSPEND',          'SUSPENDED',           false),
 (16, 'SUSPENDED',           'RESUME',           'AWAITING_ACCEPTANCE', true),
 (16, 'SUSPENDED',           'RESUME',           'ACCEPTED',            true),
 (16, 'SUSPENDED',           'RESUME',           'IN_PROGRESS',         true),
 (16, 'SUSPENDED',           'RESUME',           'CONSTRUCTION_DONE',   true),
 (16, 'SUSPENDED',           'RESUME',           'REWORK_REQUIRED',     true),
 (17, 'UNASSIGNED',          'CANCEL',           'CANCELLED',           false),
 (17, 'AWAITING_ACCEPTANCE', 'CANCEL',           'CANCELLED',           false),
 (17, 'ACCEPTED',            'CANCEL',           'CANCELLED',           false),
 (17, 'IN_PROGRESS',         'CANCEL',           'CANCELLED',           false),
 (17, 'CONSTRUCTION_DONE',   'CANCEL',           'CANCELLED',           false),
 (17, 'REWORK_REQUIRED',     'CANCEL',           'CANCELLED',           false),
 (17, 'PASSED',              'CANCEL',           'CANCELLED',           false),
 (17, 'CREW_REPORTED',       'CANCEL',           'CANCELLED',           false),
 (17, 'SUSPENDED',           'CANCEL',           'CANCELLED',           false);

ALTER TABLE task_status_history
    ADD CONSTRAINT fk_history_rule FOREIGN KEY (from_status, action, to_status)
        REFERENCES task_transition_rule (from_status, action, to_status);

-- =====================================================================
-- KHUNG NHÌN VÀ HÀM PHỤC VỤ THEO DÕI, BÁO CÁO (FR-33, FR-37, FR-45, FR-46)
-- =====================================================================

-- Hàng chờ kiểm của dự án, sắp theo thời gian chờ giảm dần (FR-37)
CREATE VIEW v_inspection_queue AS
SELECT r.id AS request_id, t.project_id, t.id AS task_id, t.code AS task_code, t.name AS task_name,
       ar.code AS area_code, c.code AS crew_code, p.name AS point_name, p.timing, r.request_type, r.is_supplementary,
       r.queued_at, round(extract(epoch FROM now() - r.queued_at) / 3600, 1) AS waiting_hours
  FROM inspection_request r
  JOIN task t ON t.id = r.task_id
  JOIN area ar ON ar.id = t.area_id
  JOIN inspection_point p ON p.id = r.inspection_point_id
  LEFT JOIN crew_assignment a ON a.task_id = t.id AND a.revoked_at IS NULL
  LEFT JOIN crew c ON c.id = a.crew_id
 WHERE r.status = 'WAITING';

-- Bảng theo dõi: hạn hiệu lực, sắp đến hạn, quá hạn, vướng mắc chặn đang mở (FR-33; RL-15)
CREATE VIEW v_task_tracking AS
SELECT t.id AS task_id, t.project_id, t.area_id, t.code, t.name, t.status, t.due_date, t.suspended_days,
       t.effective_due_date, c.code AS crew_code,
       (t.status IN ('UNASSIGNED', 'AWAITING_ACCEPTANCE', 'ACCEPTED', 'IN_PROGRESS')
        AND vn_today() > t.effective_due_date) AS is_overdue,
       (t.status IN ('UNASSIGNED', 'AWAITING_ACCEPTANCE', 'ACCEPTED', 'IN_PROGRESS')
        AND vn_today() BETWEEN t.effective_due_date - th.due_soon_days AND t.effective_due_date) AS is_due_soon,
       bi.open_blocking_issues, bi.oldest_blocking_days
  FROM task t
  JOIN project_threshold th ON th.project_id = t.project_id
  LEFT JOIN crew_assignment a ON a.task_id = t.id AND a.revoked_at IS NULL
  LEFT JOIN crew c ON c.id = a.crew_id
  LEFT JOIN LATERAL (
        SELECT count(*) AS open_blocking_issues,
               max(vn_today() - (i.recorded_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date) AS oldest_blocking_days
          FROM issue i WHERE i.task_id = t.id AND i.is_blocking AND i.status <> 'CLOSED') bi ON true;

-- Kết quả lần kiểm đầu của từng mốc trong từng Công việc (FR-46, tỷ lệ Đạt ở lần kiểm đầu)
CREATE VIEW v_first_inspection AS
SELECT DISTINCT ON (i.task_id, i.inspection_point_id)
       i.task_id, i.inspection_point_id, t.project_id, t.work_type_id, i.crew_id, i.id AS inspection_id,
       i.conclusion, i.recorded_at
  FROM inspection i JOIN task t ON t.id = i.task_id
 ORDER BY i.task_id, i.inspection_point_id, i.recorded_at, i.id;

-- Giá trị một cột của Công việc tại thời điểm p_at, dựng lại từ nhật ký truy vết (FR-45, FR-52)
CREATE FUNCTION task_value_at(p_task bigint, p_column text, p_at timestamptz) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT coalesce(
        (SELECT l.old_values ->> p_column FROM audit_log l
          WHERE l.object_type = 'task' AND l.object_id = p_task::text AND l.old_values ? p_column AND l.occurred_at > p_at
          ORDER BY l.id LIMIT 1),
        (SELECT to_jsonb(t) ->> p_column FROM task t WHERE t.id = p_task))
$$;

-- PPC của một tuần (FR-45; MT-05): số Công việc có hạn trong tuần đạt Thi công xong đúng hạn ÷ số Công việc có hạn trong tuần
CREATE FUNCTION ppc(p_project bigint, p_week_start date)
RETURNS TABLE (planned int, done_on_time int, ppc_percent numeric)
LANGUAGE sql STABLE AS $$
    WITH wk AS (
        SELECT p_week_start AS d0, p_week_start + 6 AS d1,
               (p_week_start::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') AS ts0
    ), base AS (
        SELECT t.id,
               -- hạn hiệu lực tại đầu tuần (Công việc lập trong tuần lấy hạn lúc lập)
               task_value_at(t.id, 'due_date', wk.ts0)::date
                 + task_value_at(t.id, 'suspended_days', wk.ts0)::int AS due_at_start,
               wk.d0, wk.d1
          FROM task t, wk
         WHERE t.project_id = p_project AND t.status <> 'CANCELLED'
    ), paused AS (
        -- số ngày Tạm dừng nằm trong tuần
        SELECT b.id, coalesce(sum(greatest(0,
                   least(coalesce((h2.changed_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, vn_today()), b.d1 + 1)
                 - greatest((h.changed_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, b.d0))), 0) AS days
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
        -- lần báo Thi công xong đầu tiên không bị rút lại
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

-- =====================================================================
-- PHÂN QUYỀN Ở MỨC CƠ SỞ DỮ LIỆU (NFR-14, NFR-16)
-- Máy chủ ứng dụng kết nối bằng một tài khoản đăng nhập là thành viên của vinacon_app;
-- công cụ báo cáo, sao lưu dùng vinacon_readonly. Quyền theo vai trò nghiệp vụ kiểm ở máy chủ ứng dụng (FR-04).
-- =====================================================================
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vinacon_app') THEN CREATE ROLE vinacon_app NOLOGIN; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vinacon_readonly') THEN CREATE ROLE vinacon_readonly NOLOGIN; END IF;
END $$;
REVOKE ALL ON SCHEMA vinacon FROM PUBLIC;
GRANT USAGE ON SCHEMA vinacon TO vinacon_app, vinacon_readonly;
-- ứng dụng: đọc, thêm, sửa; không TRUNCATE
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA vinacon TO vinacon_app;
-- bảng chỉ thêm: không sửa (NFR-16); bảng quy tắc chuyển trạng thái: chỉ đọc
REVOKE UPDATE ON inspection, criterion_result, inspection_photo, daily_log, progress_update,
                 task_status_history, audit_log FROM vinacon_app;
REVOKE INSERT, UPDATE ON task_transition_rule FROM vinacon_app;
-- chỉ những bảng có trường hợp xóa hợp lệ (mục 3.4 của SRS): Công việc chưa từng giao, hạng mục, khu vực,
-- Loại công việc chưa có Công việc, phiên bản Nháp và nội dung của nó, việc tiền nhiệm khi Công việc chưa bắt đầu
GRANT DELETE ON task, task_predecessor, project_section, area, work_type, catalog_version,
                checklist_item, inspection_point, inspection_criterion TO vinacon_app;
GRANT SELECT ON ALL TABLES IN SCHEMA vinacon TO vinacon_readonly;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA vinacon TO vinacon_app, vinacon_readonly;
