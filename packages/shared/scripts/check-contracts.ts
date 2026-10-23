/**
 * Kiểm tính nhất quán của hợp đồng dùng chung. Chạy: pnpm --filter @vinacon/shared check
 * Thoát mã 1 khi có lỗi; CI chạy lệnh này trước mọi kiểm thử khác.
 */
import { z } from 'zod';
import { COMMANDS, type CommandCode } from '../src/commands';
import { QUERIES } from '../src/queries';
import { SCREENS } from '../src/screens';
import { TASK_ACTION_RULES } from '../src/task-actions';
import { TASK_STATUSES } from '../src/enums';

const errors: string[] = [];
const warn: string[] = [];

/** FR chạy tự động, không có lệnh hay truy vấn riêng (Đặc tả giao diện mục 5) */
const AUTOMATIC_FR = ['FR-04', 'FR-32', 'FR-40', 'FR-52'];

// 1. Mọi FR-01..FR-53 có nơi cài đặt
const covered = new Set<string>(AUTOMATIC_FR);
for (const c of Object.values(COMMANDS)) c.fr.forEach((f) => covered.add(f));
for (const q of Object.values(QUERIES)) q.fr.forEach((f) => covered.add(f));
for (const s of SCREENS) s.fr.forEach((f) => covered.add(f));
for (let i = 1; i <= 53; i++) {
  const fr = `FR-${String(i).padStart(2, '0')}`;
  if (!covered.has(fr)) errors.push(`${fr} chưa có lệnh, truy vấn hay màn hình nào`);
}

// 2, 3. Đường dẫn không trùng; tham số đường dẫn có trong input
const seen = new Map<string, string>();
const shapeKeys = (schema: z.ZodTypeAny): string[] => {
  let s: z.ZodTypeAny = schema;
  while (s instanceof z.ZodEffects) s = s.innerType();
  return s instanceof z.ZodObject ? Object.keys(s.shape) : [];
};
for (const [code, c] of Object.entries(COMMANDS)) {
  const key = `${c.method} ${c.path}`;
  if (seen.has(key)) errors.push(`Trùng đường dẫn ${key}: ${seen.get(key)} và ${code}`);
  seen.set(key, code);
  const keys = shapeKeys(c.input);
  for (const p of c.path.match(/:(\w+)/g) ?? []) {
    if (!keys.includes(p.slice(1))) errors.push(`${code}: tham số ${p} không có trong input`);
  }
}
for (const [code, q] of Object.entries(QUERIES)) {
  const key = `GET ${q.path}`;
  if (seen.has(key)) errors.push(`Trùng đường dẫn ${key}: ${seen.get(key)} và ${code}`);
  seen.set(key, code);
  const keys = shapeKeys(q.params);
  for (const p of q.path.match(/:(\w+)/g) ?? []) {
    if (!keys.includes(p.slice(1))) errors.push(`${code}: tham số ${p} không có trong params`);
  }
}

// 4. Lệnh nào cũng được dùng ở ít nhất một màn hình hoặc nút
const used = new Set<string>();
SCREENS.forEach((s) => (s.commands as readonly string[]).forEach((c) => used.add(c)));
TASK_ACTION_RULES.forEach((r) => r.command && used.add(r.command));
const BACKGROUND_ONLY: CommandCode[] = ['AUTH_SET_PUSH_TOKEN'];
for (const code of Object.keys(COMMANDS)) {
  if (!used.has(code) && !BACKGROUND_ONLY.includes(code as CommandCode)) warn.push(`Lệnh ${code} chưa gắn màn hình nào`);
}

// 5. Nút bảng 4.1 khớp quyền của lệnh
for (const r of TASK_ACTION_RULES) {
  if (!r.command) continue;
  const c = COMMANDS[r.command];
  if (c.actors === 'PUBLIC' || c.actors === 'ANY') continue;
  for (const role of r.roles) {
    const a = c.actors.filter((x) => x.role === role);
    if (a.length === 0) errors.push(`Nút ${r.action}: vai trò ${role} không có quyền lệnh ${r.command}`);
    for (const ch of r.channels) {
      if (!a.some((x) => x.channels.includes(ch))) errors.push(`Nút ${r.action}: ${role} trên ${ch} không có trong lệnh ${r.command}`);
    }
  }
}

// 6. Mỗi trạng thái, mỗi vai trò, mỗi kênh tối đa một nút chính (GD-01)
for (const st of TASK_STATUSES) {
  for (const role of ['CREW_LEADER', 'COORDINATOR', 'QC', 'PROJECT_MANAGER'] as const) {
    for (const ch of ['WEB', 'MOBILE'] as const) {
      const n = TASK_ACTION_RULES.filter((r) => r.primary && r.statuses.includes(st) && r.roles.includes(role) && r.channels.includes(ch)).length;
      if (n > 1) errors.push(`${st}/${role}/${ch}: ${n} nút chính`);
    }
  }
}

// 7. Mã và đường dẫn màn hình không trùng; đủ 48 màn hình
const codes = new Set<string>();
const routes = new Set<string>();
for (const s of SCREENS) {
  if (codes.has(s.code)) errors.push(`Trùng mã màn hình ${s.code}`);
  if (routes.has(s.route)) errors.push(`Trùng đường dẫn màn hình ${s.route}`);
  codes.add(s.code);
  routes.add(s.route);
}
if (SCREENS.length !== 48) errors.push(`Có ${SCREENS.length} màn hình, đặc tả có 48`);

// 8. Lệnh của màn hình phải mở được cho ít nhất một vai trò của màn hình trên kênh của màn hình
for (const s of SCREENS) {
  for (const code of s.commands as readonly CommandCode[]) {
    const c = COMMANDS[code];
    if (c.actors === 'PUBLIC' || c.actors === 'ANY') continue;
    const ok = c.actors.some((a) => (s.roles as readonly string[]).includes(a.role) && a.channels.some((ch) => (s.channels as readonly string[]).includes(ch)));
    if (!ok) errors.push(`${s.code}: lệnh ${code} không mở cho vai trò, kênh nào của màn hình`);
  }
}

console.log(`Lệnh: ${Object.keys(COMMANDS).length}, truy vấn: ${Object.keys(QUERIES).length}, màn hình: ${SCREENS.length}, nút bảng 4.1: ${TASK_ACTION_RULES.length}`);
warn.forEach((w) => console.log('CẢNH BÁO  ' + w));
errors.forEach((e) => console.log('LỖI      ' + e));
if (errors.length) process.exit(1);
console.log('Hợp đồng nhất quán.');
