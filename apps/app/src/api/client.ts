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
import { File as ExpoFile } from 'expo-file-system';

const productionApiRoot = 'https://vinacon-management-api.wcaplok-vinacon.workers.dev/api/v1';
const apiRoot = (process.env.EXPO_PUBLIC_API_URL ?? defaultApiRoot()).replace(/\/$/, '');
const apiRequestTimeoutMs = 30_000;
type SessionInvalidCode = 'SESSION_EXPIRED' | 'UNAUTHENTICATED';
let sessionInvalidHandler: ((code: SessionInvalidCode, token: string) => void) | null = null;

export function registerSessionInvalidHandler(handler: (code: SessionInvalidCode, token: string) => void): () => void {
  sessionInvalidHandler = handler;
  return () => {
    if (sessionInvalidHandler === handler) sessionInvalidHandler = null;
  };
}

export function getApiUrl(path: string): string {
  return `${apiRoot}${path.startsWith('/') ? path : `/${path}`}`;
}

function defaultApiRoot(): string {
  if (Platform.OS === 'web') {
    return __DEV__ ? 'http://localhost:3000/api/v1' : productionApiRoot;
  }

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

export class LocalPhotoUnavailableError extends Error {
  constructor() {
    super('Ảnh kiểm không còn trên thiết bị. Vui lòng chụp lại ảnh trước khi gửi kết quả.');
    this.name = 'LocalPhotoUnavailableError';
  }
}

export async function runCommand<C extends CommandCode>(
  code: C, input: CommandInput<C>, authToken?: string,
): Promise<unknown> {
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
  }, def.actors === 'PUBLIC' ? null : authToken);
}

export async function runQuery<Q extends QueryCode>(
  code: Q, params: QueryParams<Q>, signal?: AbortSignal, authToken?: string,
): Promise<unknown> {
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
  return request(`${path}${suffix}`, { method: 'GET', signal }, authToken);
}

export async function uploadInspectionPhoto(input: {
  localUri: string;
  clientUuid: string;
  requestId: number;
  deviceTime: string;
}, authToken?: string): Promise<unknown> {
  const token = authToken ?? await getStoredToken();
  const headers: Record<string, string> = {
    'X-Channel': 'MOBILE',
    'X-App-Version': '1.0.0',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const form = new FormData();
  form.append('clientUuid', input.clientUuid);
  form.append('requestId', String(input.requestId));
  form.append('deviceTime', input.deviceTime);
  const photoFile = new ExpoFile(input.localUri);
  if (!photoFile.exists) throw new LocalPhotoUnavailableError();
  form.append('file', photoFile, `${input.clientUuid}.jpg`);
  let response: Response;
  let data: unknown;
  try {
    ({ response, data } = await withApiTimeout<{ response: Response; data: unknown }>(async (signal) => {
      const response = await fetch(`${apiRoot}/photos`, { method: 'POST', headers, body: form, signal });
      const data: unknown = await response.json().catch(() => ({}));
      return { response, data };
    }));
  } catch (error) {
    if (isMissingLocalPhoto(error)) throw new LocalPhotoUnavailableError();
    throw error;
  }
  if (!response.ok) {
    const parsed = errorBodySchema.safeParse(data);
    if (parsed.success) throw new ApiClientError(response.status, parsed.data);
    throw new Error('Không tải được ảnh kiểm');
  }
  return data;
}

function isMissingLocalPhoto(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return /FileNotFoundException|ENOENT|No such file or directory/i.test(error.message);
}

export async function downloadExcelExport(params: QueryParams<'EXPORT_EXCEL'>): Promise<void> {
  if (Platform.OS !== 'web') throw new Error('Chỉ hỗ trợ tải tệp trên Web');
  const def = QUERIES.EXPORT_EXCEL;
  const parsed = def.params.parse(params) as Record<string, unknown>;
  const path = fillPath(def.path, parsed);
  const pathNames = [...def.path.matchAll(/:([^/]+)/g)].map((match) => match[1]);
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(parsed)) {
    if (pathNames.includes(key) || value === undefined || value === null) continue;
    query.set(key, String(value));
  }
  await requestDownload(`${path}${query.size > 0 ? `?${query.toString()}` : ''}`, 'bao-cao.xlsx');
}

export async function downloadInspectionPdf(params: QueryParams<'EXPORT_INSPECTION_PDF'>): Promise<void> {
  if (Platform.OS !== 'web') throw new Error('Chỉ hỗ trợ tải tệp trên Web');
  const def = QUERIES.EXPORT_INSPECTION_PDF;
  const parsed = def.params.parse(params) as Record<string, unknown>;
  await requestDownload(fillPath(def.path, parsed), 'phieu-kiem.pdf');
}

export async function downloadTaskFormPdf(params: QueryParams<'EXPORT_TASK_FORM_PDF'>): Promise<void> {
  if (Platform.OS !== 'web') throw new Error('Chỉ hỗ trợ tải tệp trên Web');
  const def = QUERIES.EXPORT_TASK_FORM_PDF;
  const parsed = def.params.parse(params) as Record<string, unknown>;
  await requestDownload(fillPath(def.path, parsed), 'phieu-bieu-mau.pdf');
}

function fillPath(path: string, values: Record<string, unknown>): string {
  return path.replace(/:([^/]+)/g, (_match, key: string) => {
    const value = values[key];
    if (value === undefined || value === null) throw new Error(`Thiếu tham số đường dẫn ${key}`);
    return encodeURIComponent(String(value));
  });
}

async function request(path: string, init: RequestInit, authToken?: string | null): Promise<unknown> {
  const token = authToken === undefined ? await getStoredToken() : authToken;
  const channel = Platform.OS === 'web' ? 'WEB' : 'MOBILE';
  const headers: Record<string, string> = {
    'X-Channel': channel,
    'X-App-Version': '1.0.0',
  };
  if (init.body) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const { response, data } = await withApiTimeout<{ response: Response; data: unknown }>(async (signal) => {
    const response = await fetch(`${apiRoot}${path}`, { ...init, headers, signal });
    const data: unknown = await response.json().catch(() => ({}));
    return { response, data };
  }, init.signal ?? undefined);
  if (!response.ok) {
    const parsed = errorBodySchema.safeParse(data);
    if (parsed.success) {
      notifySessionInvalid(parsed.data.error.code, token);
      throw new ApiClientError(response.status, parsed.data);
    }
    throw new Error('Lỗi máy chủ');
  }
  return data;
}

async function withApiTimeout<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  parentSignal?: AbortSignal,
): Promise<T> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, apiRequestTimeoutMs);
  const abortFromCaller = () => controller.abort();
  if (parentSignal?.aborted) abortFromCaller();
  else parentSignal?.addEventListener('abort', abortFromCaller, { once: true });

  try {
    const result = await operation(controller.signal);
    if (timedOut) throw new Error('Máy chủ không phản hồi sau 30 giây. Vui lòng thử lại.');
    return result;
  } catch (error) {
    if (timedOut) throw new Error('Máy chủ không phản hồi sau 30 giây. Vui lòng thử lại.');
    throw error;
  } finally {
    globalThis.clearTimeout(timer);
    parentSignal?.removeEventListener('abort', abortFromCaller);
  }
}

async function requestDownload(path: string, fallbackName: string): Promise<void> {
  const token = await getStoredToken();
  const headers: Record<string, string> = { 'X-Channel': 'WEB', 'X-App-Version': '1.0.0' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const { response, data, blob } = await withApiTimeout<{
    response: Response;
    data: unknown;
    blob: Blob | null;
  }>(async (signal) => {
    const response = await fetch(`${apiRoot}${path}`, { method: 'GET', headers, signal });
    if (!response.ok) {
      const data: unknown = await response.json().catch(() => ({}));
      return { response, data, blob: null };
    }
    return { response, data: null, blob: await response.blob() };
  });
  if (!response.ok) {
    const parsed = errorBodySchema.safeParse(data);
    if (parsed.success) {
      notifySessionInvalid(parsed.data.error.code, token);
      throw new ApiClientError(response.status, parsed.data);
    }
    throw new Error('Không tải được tệp');
  }
  if (!blob) throw new Error('Không tải được tệp');
  const fileName = downloadFileName(response.headers.get('Content-Disposition')) ?? fallbackName;
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = fileName;
  link.style.display = 'none';
  document.body.append(link);
  link.click();
  link.remove();
  // Thu hồi blob ngay ở nhịp kế tiếp là trình duyệt chưa kịp đọc xong nội dung và tệp không xuống.
  // Giữ lại đủ lâu cho lượt tải bắt đầu rồi mới giải phóng bộ nhớ.
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
}

function downloadFileName(disposition: string | null): string | null {
  if (!disposition) return null;
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
  if (encoded) {
    try {
      return decodeURIComponent(encoded);
    } catch {
      return null;
    }
  }
  return /filename="?([^";]+)"?/i.exec(disposition)?.[1] ?? null;
}

export function notifySessionInvalid(code: string, token: string | null): void {
  if (token && Platform.OS === 'web' && (code === 'SESSION_EXPIRED' || code === 'UNAUTHENTICATED')) {
    sessionInvalidHandler?.(code, token);
  }
}
