-- Issue #116: cấp quyền xóa nghề cho vai trò ứng dụng; lệnh chỉ cho xóa nghề chưa được sử dụng.
-- Quyền nghiệp vụ vẫn kiểm tra tại API; bảng trade không nhận quyền xóa theo mặc định.
GRANT DELETE ON TABLE vinacon.trade TO vinacon_app;
