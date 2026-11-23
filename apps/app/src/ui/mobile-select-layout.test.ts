import { describe, expect, it } from 'vitest';
import { getMobileDropdownHeight } from './select-options';

describe('getMobileDropdownHeight', () => {
  it('gives short option lists enough height to render', () => {
    expect(getMobileDropdownHeight(3, false, 800)).toBe(152);
  });

  it('caps long searchable lists to the visible screen area', () => {
    expect(getMobileDropdownHeight(25, true, 800)).toBe(560);
  });

  it('keeps the empty state visible when there are no options', () => {
    expect(getMobileDropdownHeight(0, false, 800)).toBe(64);
  });
});
