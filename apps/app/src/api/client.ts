import { Platform } from 'react-native';
import Constants from 'expo-constants';
import {
  COMMANDS,
  QUERIES,
  errorBodySchema,
  type CommandCode,
  type CommandInput,
  type CommandParsed,
  type QueryCode,
  type QueryParams,
} from '@vinacon/shared';
import { getStoredToken } from '../session-storage';

const apiRoot = (process.env.EXPO_PUBLIC_API_URL ?? defaultApiRoot()).replace(/\/$/, '');

export function getApiUrl(path: string): string {
  return `${apiRoot}${path.startsWith('/') ? path : `/${path}`}`;
}

function defaultApiRoot(): string {
  if (Platform.OS === 'web') return 'http://localhost:3000/api/v1';

  const hostUri = Constants.expoConfig?.hostUri;
  if (!hostUri) return 'http://localhost:3000/api/v1';

  const expoUrl = new URL(hostUri.includes('://') ? hostUri : `http://${hostUri}`);
  return `http://${expoUrl.hostname}:3000/api/v1`;
}

export class ApiClientError extends Error {
  readonly status: number;
  readonly body: ReturnType<typeof errorBodySchema.parse>;

  constructor(status: number, body: ReturnType<typeof errorBodySchema.parse>) {
    super(body.error.message);
    this.name = 'ApiClientError';
    this.status = status;
    this.body = body;
  }
}

export async function runCommand<C extends CommandCode>(code: C, input: CommandInput<C>): Promise<unknown> {
  const def = COMMANDS[code];
  const parsed = def.input.parse(input) as CommandParsed<C>;
  const path = fillPath(def.path, parsed as Record<string, unknown>);
  const hasBody = def.method !== 'DELETE';
  const bodyData = { ...(parsed as Record<string, unknown>) };
  if (typeof input === 'object' && input !== null) {
    for (const [key, value] of Object.entries(input)) {
      if (value === '' && bodyData[key] === undefined) {
        bodyData[key] = '';
      }
    }
  }
  return request(path, {
    method: def.method,
    ...(hasBody ? { body: JSON.stringify(bodyData) } : {}),
  });
}

export async function runQuery<Q extends QueryCode>(code: Q, params: QueryParams<Q>): Promise<unknown> {
  const def = QUERIES[code];
  const parsed = def.params.parse(params) as Record<string, unknown>;
  const path = fillPath(def.path, parsed);
  const pathNames = [...def.path.matchAll(/:([^/]+)/g)].map((match) => match[1]);
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(parsed)) {
    if (pathNames.includes(key) || value === undefined || value === null) continue;
    query.set(key, String(value));
  }
  const suffix = query.size > 0 ? `?${query.toString()}` : '';
  return request(`${path}${suffix}`, { method: 'GET' });
}

function fillPath(path: string, values: Record<string, unknown>): string {
  return path.replace(/:([^/]+)/g, (_match, key: string) => {
    const value = values[key];
    if (value === undefined || value === null) throw new Error(`Thiếu tham số đường dẫn ${key}`);
    return encodeURIComponent(String(value));
  });
}

async function request(path: string, init: RequestInit): Promise<unknown> {
  const token = await getStoredToken();
  const channel = Platform.OS === 'web' ? 'WEB' : 'MOBILE';
  const headers: Record<string, string> = {
    'X-Channel': channel,
    'X-App-Version': '1.0.0',
  };
  if (init.body) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${apiRoot}${path}`, { ...init, headers });
  const data: unknown = await response.json().catch(() => ({}));
  if (!response.ok) {
    const parsed = errorBodySchema.safeParse(data);
    if (parsed.success) throw new ApiClientError(response.status, parsed.data);
    throw new Error('Lỗi máy chủ');
  }
  return data;
}
