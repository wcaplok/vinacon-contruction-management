import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({
  Platform: {
    OS: 'ios',
    select: (options: { default?: unknown }) => options.default,
  },
}));
import { color, font, touch } from './theme';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const mobileScreensRoot = join(repositoryRoot, 'apps/app/app/m');
const sharedMobileFiles = [
  'apps/app/src/ui/DateField.tsx',
  'apps/app/src/ui/SelectField.tsx',
  'apps/app/src/ui/Button.tsx',
  'apps/app/src/ui/Field.tsx',
  'apps/app/src/ui/NetworkStrip.tsx',
  'apps/app/src/ui/ProjectPicker.tsx',
  'apps/app/src/ui/TaskActionSheet.tsx',
  'apps/app/src/ui/MobileShell.tsx',
  'apps/app/src/ui/ConfirmDialog.tsx',
  'apps/app/src/ui/RejectDialog.tsx',
  'apps/app/src/ui/Timeline.tsx',
];

async function listTypeScriptFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map(async (entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return listTypeScriptFiles(path);
    return entry.isFile() && entry.name.endsWith('.tsx') ? [path] : [];
  }));
  return nested.flat();
}

function contrastRatio(foreground: string, background: string): number {
  const luminance = (value: string) => {
    const channels = value.match(/[a-f\d]{2}/gi)?.map((channel) => parseInt(channel, 16) / 255) ?? [];
    const linear = channels.map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
    return 0.2126 * (linear[0] ?? 0) + 0.7152 * (linear[1] ?? 0) + 0.0722 * (linear[2] ?? 0);
  };
  const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (values[0]! + 0.05) / (values[1]! + 0.05);
}

async function styleDeclaration(relativePath: string, name: string): Promise<string> {
  const source = await readFile(join(repositoryRoot, relativePath), 'utf8');
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = source.match(new RegExp(`(?:^|\\s)${escapedName}:\\s*\\{([^}]*)\\}`, 'm'));
  expect(match, `${relativePath} must define the ${name} style`).toBeTruthy();
  return match?.[1] ?? '';
}

function hasMinimumTouchSize(style: string): boolean {
  const dimensions = [...style.matchAll(/\b(?:min)?(?:width|height)\s*:\s*(\d+|touch\.minSize)/gi)];
  return style.includes('touch.minSize') || dimensions.some(([, value]) => Number(value) >= 48);
}

describe('TC-61: ngưỡng dễ đọc và vùng chạm trên Mobile', () => {
  it('không khai báo chữ nội dung nhỏ hơn 16 sp trong màn hình Mobile', async () => {
    const files = await listTypeScriptFiles(mobileScreensRoot);
    const violations = (await Promise.all(files.map(async (path) => {
      const source = await readFile(path, 'utf8');
      return [...source.matchAll(/fontSize\s*:\s*(\d+)/g)]
        .filter((match) => Number(match[1]) < 16)
        .map((match) => `${path.slice(repositoryRoot.length + 1)}:${match[1]} sp`);
    }))).flat();

    expect(violations).toEqual([]);
    expect(font.mobile.body).toBeGreaterThanOrEqual(16);
    expect(font.mobile.small).toBeGreaterThanOrEqual(16);
  });

  it('dùng vùng chạm tối thiểu 48 dp và độ tương phản chữ đạt 4,5:1', () => {
    expect(touch.minSize).toBeGreaterThanOrEqual(48);
    expect(contrastRatio(color.text, color.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(color.textMuted, color.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(color.textMuted, '#E5E7EB')).toBeGreaterThanOrEqual(4.5);
    for (const [background, foreground] of Object.values(color.status)) {
      expect(contrastRatio(foreground, background)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('giữ các nút và lựa chọn chính có vùng chạm ít nhất 48 dp', async () => {
    const touchTargets: Array<[string, string]> = [
      ['apps/app/app/m/inspections/[inspectionId].tsx', 'back'],
      ['apps/app/app/m/inspections/[inspectionId].tsx', 'lightboxClose'],
      ['apps/app/app/m/p/[projectId]/crew-tasks.tsx', 'filter'],
      ['apps/app/app/m/p/[projectId]/issues.tsx', 'tab'],
      ['apps/app/app/m/p/[projectId]/issues.tsx', 'taskLink'],
      ['apps/app/app/m/p/[projectId]/tasks.tsx', 'warningButton'],
      ['apps/app/app/m/tasks/[taskId]/index.tsx', 'tab'],
      ['apps/app/app/m/tasks/[taskId]/index.tsx', 'logAction'],
      ['apps/app/app/m/tasks/[taskId]/log.tsx', 'back'],
      ['apps/app/app/m/tasks/[taskId]/log.tsx', 'correctionLink'],
      ['apps/app/app/m/tasks/[taskId]/progress.tsx', 'back'],
      ['apps/app/app/m/tasks/[taskId]/progress.tsx', 'step'],
      ['apps/app/app/m/tasks/[taskId]/review-request.tsx', 'proposalOption'],
      ['apps/app/app/m/inspection-requests/[requestId]/camera.tsx', 'back'],
      ['apps/app/app/m/inspection-requests/[requestId]/index.tsx', 'removePhoto'],
      ['apps/app/src/ui/DateField.tsx', 'calendarButton'],
      ['apps/app/src/ui/DateField.tsx', 'navBtn'],
      ['apps/app/src/ui/DateField.tsx', 'dayCell'],
      ['apps/app/src/ui/DateField.tsx', 'footerBtn'],
      ['apps/app/src/ui/SelectField.tsx', 'option'],
      ['apps/app/src/ui/Button.tsx', 'base'],
      ['apps/app/src/ui/NotificationBell.tsx', 'button'],
      ['apps/app/src/ui/NetworkStrip.tsx', 'strip'],
      ['apps/app/src/ui/ProjectPicker.tsx', 'triggerCompact'],
    ];
    const violations = await Promise.all(touchTargets.map(async ([file, styleName]) => {
      const style = await styleDeclaration(file, styleName);
      return hasMinimumTouchSize(style) ? null : `${file}:${styleName}`;
    }));

    expect(violations.filter(Boolean)).toEqual([]);
    expect(touch.minSize).toBeGreaterThanOrEqual(48);
  });

  it('giữ chữ của thành phần Mobile dùng chung từ 16 sp trở lên', async () => {
    const sources = await Promise.all(sharedMobileFiles.map((path) => readFile(join(repositoryRoot, path), 'utf8')));
    const violations = sources.flatMap((source, index) => [...source.matchAll(/fontSize\s*:\s*(\d+)/g)]
      .filter(([, value]) => Number(value) < 16)
      .map(([, value]) => `${sharedMobileFiles[index]}:${value} sp`));

    expect(violations).toEqual([]);
  });
});
