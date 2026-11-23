import { describe, expect, it } from 'vitest';
import { availableProjectId, projectOptions } from './project-options';

describe('TP-09: chọn dự án', () => {
  const projects = [
    { id: 1, code: 'NX', name: 'Nhà xưởng Đông An', status: 'CLOSED' },
    { id: 2, code: 'T1', name: 'Trường học', status: 'ACTIVE' },
    { id: 3, code: 'DA', name: 'Đường Đông An', status: 'ACTIVE' },
    { id: 4, code: 'K1', name: 'Kho hàng', status: 'PREPARING' },
    { id: 5, code: 'C1', name: 'Cầu Bình An', status: 'SUSPENDED' },
  ] as const;

  it('hiển thị theo thứ tự máy chủ, kể cả khi dự án mới nhất đã kết thúc', () => {
    expect(projectOptions(projects, '').map(p => p.id)).toEqual([1, 2, 3, 4, 5]);
  });
  it('tìm cả dự án đã kết thúc theo tên không dấu hoặc mã', () => {
    expect(projectOptions(projects, ' dong an ').map(p => p.id)).toEqual([1, 3]);
    expect(projectOptions(projects, 'nx').map(p => p.id)).toEqual([1]);
    expect(projectOptions(projects, 'không có')).toEqual([]);
  });
  it('chỉ khôi phục dự án còn trong phạm vi tài khoản', () => {
    expect(availableProjectId(projects, 5)).toBe(5);
    expect(availableProjectId(projects, 99)).toBe(1);
    expect(availableProjectId([], 5)).toBeNull();
  });
});
