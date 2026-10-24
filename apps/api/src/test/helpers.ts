import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect } from 'vitest';
import { COMMANDS, QUERIES, type CommandCode, type QueryCode } from '@vinacon/shared';
import { db } from '../db/kysely';
import { createApp } from '../app';

export interface Session {
  token: string;
  channel: 'WEB' | 'MOBILE';
  accountId: number;
}

export interface ApiErrorBody {
  code: string;
  message: string;
  rule?: string;
  fields?: Record<string, string>;
}

export interface ApiResult<T = unknown> {
  response: Response;
  body: T;
}

interface LoginBody {
  token: string;
  me: { accountId: number };
}

let requestNumber = 0;
let accountNumber = 0;
const app = createApp();
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../');

export function useTestDatabase(): void {
  beforeAll(() => resetDb(), 120_000);
  afterAll(async () => db.destroy());
}

export function resetDb(): void {
  const ownerUrl = process.env.OWNER_URL ?? 'postgres://vinacon_owner:dev@localhost:5432/vinacon_test';
  if (new URL(ownerUrl).pathname !== '/vinacon_test') {
    throw new Error('Không được dựng lại CSDL ngoài vinacon_test trong bộ kiểm thử');
  }
  execFileSync('bash', [resolve(repoRoot, 'db/reset.sh')], {
    cwd: repoRoot,
    env: process.env,
    stdio: 'pipe',
  });
}

export async function request<T = unknown>(
  path: string,
  options: { method?: string; body?: unknown; session?: Session | null; sourceIp?: string } = {},
): Promise<ApiResult<T>> {
  requestNumber += 1;
  const headers = new Headers({ 'X-Forwarded-For': options.sourceIp ?? `198.51.100.${requestNumber}` });
  if (options.session) {
    headers.set('Authorization', `Bearer ${options.session.token}`);
    headers.set('X-Channel', options.session.channel);
  }
  if (options.body !== undefined) headers.set('Content-Type', 'application/json');
  const response = await app.request(new Request(new URL(path, 'http://localhost'), {
    method: options.method ?? 'GET',
    headers,
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  }));
  let body: T;
  try {
    body = await response.json() as T;
  } catch {
    body = null as T;
  }
  return { response, body };
}

export async function cmd<T = unknown>(
  session: Session | null,
  code: CommandCode,
  input: Record<string, unknown>,
  sourceIp?: string,
): Promise<ApiResult<T>> {
  const def = COMMANDS[code] as { path: string; method: string };
  const path = expandPath(def.path, input);
  return request<T>(`/api/v1${path}`, { method: def.method, body: input, session, sourceIp });
}

export async function q<T = unknown>(
  session: Session,
  code: QueryCode,
  params: Record<string, unknown> = {},
): Promise<ApiResult<T>> {
  const def = QUERIES[code] as { path: string };
  const path = expandPath(def.path, params);
  const pathKeys = new Set([...def.path.matchAll(/:([A-Za-z][A-Za-z0-9]*)/g)].map((match) => match[1]));
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && !pathKeys.has(key)) search.set(key, String(value));
  }
  const suffix = search.size ? `?${search.toString()}` : '';
  return request<T>(`/api/v1${path}${suffix}`, { session });
}

export async function login(
  phone: string,
  password = 'Vinacon2026',
  channel: 'WEB' | 'MOBILE' = 'WEB',
): Promise<Session> {
  const result = await cmd<LoginBody>(null, 'AUTH_LOGIN', {
    phone,
    password,
    channel,
    ...(channel === 'MOBILE' ? { devicePlatform: 'ANDROID' } : {}),
  });
  if (!result.response.ok) {
    const failure = await getError(result);
    throw new Error(`Không đăng nhập được: ${failure.code} - ${failure.message}`);
  }
  return { token: result.body.token, channel, accountId: result.body.me.accountId };
}

export async function expectError<T>(
  promise: Promise<ApiResult<T>>,
  code: string,
  rule?: string,
): Promise<ApiErrorBody> {
  const result = await promise;
  expect(result.response.ok).toBe(false);
  const error = await getError(result);
  expect(error.code).toBe(code);
  if (rule) expect(error.rule).toBe(rule);
  return error;
}

export function uniquePhone(): string {
  accountNumber += 1;
  return `09${String((Date.now() + accountNumber) % 100_000_000).padStart(8, '0')}`;
}

export async function sessionIdForToken(token: string): Promise<string> {
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const row = await db.selectFrom('auth_session').select('id').where('token_hash', '=', tokenHash).executeTakeFirstOrThrow();
  return row.id;
}

export async function getError<T>(result: ApiResult<T>): Promise<ApiErrorBody> {
  const body = result.body as { error?: ApiErrorBody } | null;
  if (!body?.error) throw new Error(`Phản hồi không có lỗi, HTTP ${result.response.status}`);
  return body.error;
}

function expandPath(path: string, params: Record<string, unknown>): string {
  return path.replace(/:([A-Za-z][A-Za-z0-9]*)/g, (_match, key: string) => {
    const value = params[key];
    if (typeof value !== 'string' && typeof value !== 'number') throw new Error(`Thiếu tham số đường dẫn ${key}`);
    return encodeURIComponent(String(value));
  });
}
