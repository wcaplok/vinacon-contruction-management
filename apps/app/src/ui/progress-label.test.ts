import { describe, expect, it } from 'vitest';
import { PROGRESS_STEP_LABEL } from '@vinacon/shared';

describe('Nhãn bước tiến độ', () => {
  it('hiển thị NEAR_DONE là Hoàn tất', () => {
    expect(PROGRESS_STEP_LABEL.NEAR_DONE).toBe('Hoàn tất');
  });
});
