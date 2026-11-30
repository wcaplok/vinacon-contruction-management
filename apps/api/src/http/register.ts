import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { Context, Hono } from 'hono';
import { COMMANDS, QUERIES, type CommandCode, type QueryCode } from '@vinacon/shared';
import { config } from '../config';
import { commandHandlers } from '../commands';
import type { CommandHandler } from '../commands/types';
import { queryHandlers } from '../queries';
import type { QueryHandler } from '../queries/types';
import { authenticateRequest } from '../auth/session';
import { authorize } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withVinaconSearchPath } from '../db/kysely';
import { errorResponse } from './respond-error';
import { queryStream } from './query-stream';
import { normalizeBooleanQueryParams } from './query-params';

const apiRoot = '/api/v1';
const maxJsonBytes = 1_000_000;
const queriesUsingStoredSqlObjects = new Set<QueryCode>([
  'TASK', 'TASK_TRACKING', 'MY_CREW_TASKS', 'INSPECTION', 'TASK_START_BLOCKERS',
  'TASK_COMPLETE_BLOCKERS', 'EXCEPTIONS', 'OVERVIEW', 'REPORT_PROGRESS', 'REPORT_ISSUES',
  'EXPORT_EXCEL', 'EXPORT_TASK_FORM_PDF',
]);
const loginWindows = new Map<string, { startedAt: number; count: number }>();

export function registerRoutes(app: Hono): void {
  for (const code of Object.keys(COMMANDS) as CommandCode[]) {
    const def = COMMANDS[code];
    const handler = commandHandlers[code] as CommandHandler<CommandCode> | undefined;
    if (!handler) {
      if (!config.ALLOW_MISSING_HANDLERS) throw new Error(`Thiếu bộ xử lý lệnh ${code}`);
      continue;
    }
    app.on(def.method, `${apiRoot}${def.path}`, async (c) => {
      try {
        if (code === 'AUTH_LOGIN' && !allowLoginRequest(clientIp(c))) {
          return c.json(
            { error: { code: 'UNAUTHENTICATED', message: 'Đã vượt quá số lần đăng nhập cho phép. Thử lại sau một phút.' } },
            429,
          );
        }
          let body: unknown = {};
          if (def.actors === 'PUBLIC' || def.offline === true) {
            body = code === 'PHOTO_UPLOAD' ? await readPhotoUpload(c) : await readJson(c);
          }
          const deviceTime = asRecord(body).deviceTime;
          const ctx = def.actors === 'PUBLIC' ? null : await authenticateRequest(c, {
            offlineCommand: def.offline === true,
            ...(typeof deviceTime === 'string' ? { deviceTime } : {}),
          });
          if (def.actors !== 'PUBLIC' && def.offline !== true) {
            body = code === 'PHOTO_UPLOAD' ? await readPhotoUpload(c) : await readJson(c);
          }
          const rawBody = asRecord(body);
          const normalizedBody = (code === 'AREA_UPDATE' && rawBody.locationDesc === null)
            ? { ...rawBody, locationDesc: '' }
            : rawBody;
          const params = coercePathParams(c.req.param());
          const input = def.input.parse({ ...normalizedBody, ...params });
          const authorizationInput = code === 'PHOTO_UPLOAD'
            ? { ...asRecord(input), requestId: rawBody.requestId, deviceTime: rawBody.deviceTime }
            : input;
          const handlerInput = code === 'PHOTO_UPLOAD'
            ? {
                ...asRecord(input),
                file: rawBody.file,
                requestId: typeof rawBody.requestId === 'string' ? Number(rawBody.requestId) : undefined,
                deviceTime: typeof rawBody.deviceTime === 'string' ? rawBody.deviceTime : undefined,
              }
            : (code === 'AREA_UPDATE' && 'locationDesc' in rawBody && (rawBody.locationDesc === '' || rawBody.locationDesc === null))
            ? { ...asRecord(input), locationDesc: null }
            : input;
          await authorize(ctx, def, authorizationInput, code, 'COMMAND');
          return c.json(await handler(ctx, handlerInput as never));
      } catch (error) {
        const result = errorResponse(error);
        return c.json(result.body, result.status as ContentfulStatusCode);
      }
    });
  }

  for (const code of Object.keys(QUERIES) as QueryCode[]) {
    const def = QUERIES[code];
    const handler = queryHandlers[code] as QueryHandler<QueryCode> | undefined;
    if (!handler) {
      if (!config.ALLOW_MISSING_HANDLERS) throw new Error(`Thiếu bộ xử lý truy vấn ${code}`);
      continue;
    }
    const routePath = code === 'PHOTO' ? `${apiRoot}/photos/*` : `${apiRoot}${def.path}`;
    app.get(routePath, async (c) => {
      try {
        const ctx = await authenticateRequest(c);
        const pathParams = c.req.param();
        const queryParams = normalizeBooleanQueryParams(def.params, c.req.query());
        const photoFileKey = code === 'PHOTO'
          ? decodeURIComponent(c.req.path.slice(`${apiRoot}/photos/`.length))
          : undefined;
        const params = {
          ...queryParams,
          ...coercePathParams(pathParams),
          ...(photoFileKey === undefined ? {} : { fileKey: photoFileKey }),
        };
        const input = def.params.parse(params);
        await authorize(ctx, def, input, code, 'QUERY');
        if (code === 'NOTIFICATIONS' && c.req.header('accept') === 'text/event-stream') return queryStream(c, ctx);
        const executeHandler = () => handler(ctx, input as never);
        const result = queriesUsingStoredSqlObjects.has(code)
          ? await withVinaconSearchPath(executeHandler)
          : await executeHandler();
        if (code === 'PHOTO') {
          const photo = result as { bytes: Uint8Array; mimeType: string };
          if (!['image/jpeg', 'image/png', 'image/webp'].includes(photo.mimeType)) {
            throw new ApiError('NOT_FOUND', 'Không tìm thấy tệp ảnh kiểm');
          }
          const bytes = new Uint8Array(photo.bytes.byteLength);
          bytes.set(photo.bytes);
          return c.body(bytes, 200, {
            'Cache-Control': 'private, max-age=86400',
            'Content-Type': photo.mimeType,
            'X-Content-Type-Options': 'nosniff',
          });
        }
          if (code === 'EXPORT_EXCEL' || code === 'EXPORT_INSPECTION_PDF' || code === 'EXPORT_TASK_FORM_PDF') {
            if (!isBinaryFileResult(result)) throw new Error(`Bộ xử lý ${code} không trả về tệp hợp lệ`);
            const expectedMimeType = code === 'EXPORT_EXCEL'
              ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
              : 'application/pdf';
            if (result.mimeType !== expectedMimeType) throw new Error(`Bộ xử lý ${code} trả sai định dạng tệp`);
            const bytes = new Uint8Array(result.bytes.byteLength);
            bytes.set(result.bytes);
            const fileName = result.fileName.replace(/[\r\n"\\]/g, '_');
            return c.body(bytes, 200, {
              'Cache-Control': 'private, no-store',
              'Content-Disposition': `attachment; filename="${fileName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
              'Content-Type': expectedMimeType,
              'X-Content-Type-Options': 'nosniff',
            });
          }
        return c.json(result);
      } catch (error) {
        const result = errorResponse(error);
        return c.json(result.body, result.status as ContentfulStatusCode);
      }
    });
  }
}

function isBinaryFileResult(value: unknown): value is { bytes: Uint8Array; mimeType: string; fileName: string } {
  if (typeof value !== 'object' || value === null) return false;
  const result = value as { bytes?: unknown; mimeType?: unknown; fileName?: unknown };
  return result.bytes instanceof Uint8Array && typeof result.mimeType === 'string' && typeof result.fileName === 'string';
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}

function coercePathParams(values: Record<string, string>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => {
      if (value === 'true') return [key, true];
      if (value === 'false') return [key, false];
      if (/^-?\d+$/.test(value)) return [key, Number(value)];
      return [key, value];
    }),
  );
}

async function readJson(c: Context): Promise<unknown> {
  if (!['POST', 'PUT', 'PATCH'].includes(c.req.method)) return {};
  const length = Number(c.req.header('content-length') ?? 0);
  if (length > maxJsonBytes) throw new ApiError('VALIDATION', 'Dữ liệu gửi lên vượt quá 1 MB');
  try {
    return await c.req.json();
  } catch {
    throw new ApiError('VALIDATION', 'Nội dung JSON không hợp lệ');
  }
}

async function readPhotoUpload(c: Context): Promise<Record<string, unknown>> {
  try {
    const form = await c.req.formData();
    const file = form.get('file');
    if (file === null || typeof file === 'string') {
      throw new ApiError('VALIDATION', 'Tệp ảnh không hợp lệ');
    }
    if (file.size > maxJsonBytes) throw new ApiError('VALIDATION', 'Tệp ảnh vượt quá 1 MB');
    return {
      clientUuid: form.get('clientUuid'),
      requestId: form.get('requestId'),
      deviceTime: form.get('deviceTime'),
      file,
    };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError('VALIDATION', 'Dữ liệu ảnh gửi lên không hợp lệ');
  }
}

function clientIp(c: Context): string {
  return c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
}

function allowLoginRequest(ip: string): boolean {
  const now = Date.now();
  const window = loginWindows.get(ip);
  if (!window || now - window.startedAt >= 60_000) {
    loginWindows.set(ip, { startedAt: now, count: 1 });
    return true;
  }
  if (window.count >= 10) return false;
  window.count += 1;
  return true;
}
