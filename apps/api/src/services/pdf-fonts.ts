import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getWorkerPdfFonts } from './worker-fonts';

/**
 * Phông chữ serif cho biểu mẫu in A4 (docs/09 mục 7).
 * Ưu tiên Times New Roman trong `apps/api/assets/fonts/`, kế đến dò đúng family/style qua Fontconfig,
 * cuối cùng mới dùng Liberation Serif đi kèm kho mã. TTF không được thêm vào kho mã.
 */
const fontDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '../../assets/fonts');
const timesRegularFont = resolve(fontDirectory, 'TimesNewRoman-Regular.ttf');
const timesBoldFont = resolve(fontDirectory, 'TimesNewRoman-Bold.ttf');
const compatibleRegularFont = resolve(fontDirectory, 'LiberationSerif-Regular.ttf');
const compatibleBoldFont = resolve(fontDirectory, 'LiberationSerif-Bold.ttf');

export async function resolveSerifFonts(): Promise<[string | Buffer, string | Buffer]> {
  const workerFonts = getWorkerPdfFonts();
  if (workerFonts) {
    return [Buffer.from(workerFonts.regular), Buffer.from(workerFonts.bold)];
  }

  try {
    await Promise.all([readFile(timesRegularFont), readFile(timesBoldFont)]);
    return [timesRegularFont, timesBoldFont];
  } catch {
    const systemRegular = findFontconfigFont('Regular');
    const systemBold = findFontconfigFont('Bold');
    if (systemRegular && systemBold) {
      await Promise.all([readFile(systemRegular), readFile(systemBold)]);
      return [systemRegular, systemBold];
    }
    await Promise.all([readFile(compatibleRegularFont), readFile(compatibleBoldFont)]);
    return [compatibleRegularFont, compatibleBoldFont];
  }
}

function findFontconfigFont(style: 'Regular' | 'Bold'): string | null {
  try {
    const result = execFileSync('fc-match', [
      '-f', '%{family}\\n%{file}\\n',
      `Times New Roman:style=${style}`,
    ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const [familyList, filePath] = result.trim().split(/\r?\n/);
    const isTimesNewRoman = familyList?.split(',').some((family) => family.trim() === 'Times New Roman');
    return isTimesNewRoman && filePath ? filePath : null;
  } catch {
    return null;
  }
}
