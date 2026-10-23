/**
 * Sinh phần bảng của docs/04-api.md và toàn bộ docs/13-truy-vet.md từ hợp đồng.
 * Chạy: pnpm --filter @vinacon/shared gen-docs   (sau mỗi lần sửa commands.ts, queries.ts, screens.ts)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { COMMANDS, type CommandActor } from '../src/commands';
import { QUERIES, type QueryActor } from '../src/queries';
import { SCREENS } from '../src/screens';
import { TASK_ACTION_RULES } from '../src/task-actions';
import { ROLE_LABEL } from '../src/labels';

const DOCS = resolve(dirname(fileURLToPath(import.meta.url)), '../../../docs');
const short: Record<string, string> = { ADMIN: 'QTV', PROJECT_MANAGER: 'QLDA', COORDINATOR: 'ĐPV', QC: 'QC', CREW_LEADER: 'TT' };
const ch = (c: readonly string[]) => (c.length === 2 ? 'W+M' : c[0] === 'WEB' ? 'W' : 'M');
const actors = (a: CommandActor[] | QueryActor[] | 'PUBLIC' | 'ANY') =>
  a === 'PUBLIC' ? 'Không cần đăng nhập' : a === 'ANY' ? 'Mọi người dùng' : a.map((x) => `${short[x.role]} ${ch(x.channels)} (${x.scope})`).join('; ');

function fields(schema: z.ZodTypeAny): string {
  let s: z.ZodTypeAny = schema;
  while (s instanceof z.ZodEffects) s = s.innerType();
  if (!(s instanceof z.ZodObject)) return '';
  return Object.entries(s.shape as Record<string, z.ZodTypeAny>)
    .map(([k, v]) => (v.isOptional() ? `${k}?` : k))
    .join(', ');
}
const esc = (t: string) => t.replace(/\|/g, '\\|').replace(/\n/g, ' ');

// ------------------------------------------------------------------ docs/04 bảng
let cmd = '| Mã | Tên | Phương thức, đường dẫn | Ai, kênh, phạm vi | FR | Đầu vào | app.action | Sự kiện | Ngoại tuyến |\n|---|---|---|---|---|---|---|---|---|\n';
for (const [code, c] of Object.entries(COMMANDS)) {
  cmd += `| \`${code}\` | ${c.title} | \`${c.method} ${c.path}\` | ${actors(c.actors)} | ${c.fr.join(', ')} | ${esc(fields(c.input))} | ${c.dbActions.join(', ')} | ${c.events.join(', ')} | ${c.offline ? 'Có' : ''} |\n`;
}
let qry = '| Mã | Tên | Đường dẫn (GET) | Ai, kênh, phạm vi | FR | Tham số | Trả về |\n|---|---|---|---|---|---|---|\n';
for (const [code, q] of Object.entries(QUERIES)) {
  qry += `| \`${code}\` | ${q.title} | \`${q.path}\` | ${actors(q.actors)} | ${q.fr.join(', ')} | ${esc(fields(q.params))} | ${esc(q.returns)} |\n`;
}
let notes = '';
for (const [code, c] of Object.entries(COMMANDS)) if (c.notes) notes += `- \`${code}\`: ${c.notes}\n`;

const apiPath = resolve(DOCS, '04-api.md');
const api = readFileSync(apiPath, 'utf8');
const begin = '<!-- SINH TỰ ĐỘNG: BẮT ĐẦU -->';
const end = '<!-- SINH TỰ ĐỘNG: KẾT THÚC -->';
const generated = `${begin}\n\n### 6.1 Lệnh (${Object.keys(COMMANDS).length})\n\n${cmd}\n### 6.2 Ghi chú cài đặt của lệnh\n\n${notes}\n### 6.3 Truy vấn (${Object.keys(QUERIES).length})\n\n${qry}\n${end}`;
writeFileSync(apiPath, api.replace(new RegExp(`${begin}[\\s\\S]*${end}`), generated));

// ------------------------------------------------------------------ docs/13
const frs = Array.from({ length: 53 }, (_, i) => `FR-${String(i + 1).padStart(2, '0')}`);
const AUTO: Record<string, string> = {
  'FR-04': 'authz/authorize.ts, authz/scopes.ts (mọi lệnh, truy vấn)',
  'FR-32': 'jobs/escalate-issues.ts',
  'FR-40': 'commands/INSPECTION_RECORD.ts (consecutive_fails), jobs không cần',
  'FR-52': 'Trigger fn_audit trong CSDL (tự động)',
};
let tr = '# 13. Ma trận truy vết FR → lệnh, truy vấn → màn hình → kiểm thử\n\nTệp này sinh tự động bằng `pnpm --filter @vinacon/shared gen-docs`; không sửa tay.\n\n';
tr += '| FR | Lệnh | Truy vấn | Màn hình | Kiểm thử |\n|---|---|---|---|---|\n';
for (const fr of frs) {
  const cs = Object.entries(COMMANDS).filter(([, c]) => (c.fr as readonly string[]).includes(fr)).map(([k]) => `\`${k}\``);
  const qs = Object.entries(QUERIES).filter(([, q]) => (q.fr as readonly string[]).includes(fr)).map(([k]) => `\`${k}\``);
  const ss = SCREENS.filter((s) => (s.fr as readonly string[]).includes(fr)).map((s) => s.code);
  const tc = `TC-${fr.slice(3)}`;
  tr += `| ${fr} | ${cs.join(', ') || AUTO[fr] || '—'} | ${qs.join(', ') || '—'} | ${ss.join(', ') || '—'} | ${tc} (\`apps/api/src/test/tc-${fr.slice(3)}.test.ts\`) |\n`;
}
tr += '\n## Nút bảng 4.1 → lệnh\n\n| Nút | Vai trò | Kênh | Trạng thái | Lệnh | Màn hình |\n|---|---|---|---|---|---|\n';
for (const r of TASK_ACTION_RULES) {
  tr += `| ${r.label} | ${r.roles.map((x) => ROLE_LABEL[x]).join(', ')} | ${ch(r.channels)} | ${r.statuses.length} trạng thái | ${r.command ? '`' + r.command + '`' : '(điều hướng)'} | ${r.screen ?? ''} |\n`;
}
tr += '\n## Màn hình → lệnh, truy vấn\n\n| Màn hình | Tên | Kênh | Vai trò | Đường dẫn | Truy vấn | Lệnh |\n|---|---|---|---|---|---|---|\n';
for (const s of SCREENS) {
  tr += `| ${s.code} | ${s.name} | ${ch(s.channels)} | ${s.roles.map((x) => short[x]).join(', ')} | \`${s.route}\` | ${s.queries.join(', ')} | ${s.commands.join(', ')} |\n`;
}
writeFileSync(resolve(DOCS, '13-truy-vet.md'), tr);
console.log('Đã sinh docs/04-api.md (mục 6) và docs/13-truy-vet.md');
