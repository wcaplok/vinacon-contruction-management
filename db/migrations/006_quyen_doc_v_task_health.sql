-- Cấp quyền cho vai trò ứng dụng dùng Theo dõi Công việc và Tổng quan.
SET search_path TO vinacon;

GRANT SELECT ON TABLE v_task_health TO vinacon_app, vinacon_readonly;
