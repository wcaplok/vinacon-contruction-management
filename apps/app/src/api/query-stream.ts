import { QUERIES, type QueryCode } from '@vinacon/shared';
import type { Query, QueryClient } from '@tanstack/react-query';

export interface QueryChanges { queries: QueryCode[]; projectIds: number[] }

export class QueryStreamParser {
  private buffer = '';
  push(chunk: string): QueryChanges[] {
    this.buffer += chunk;
    this.buffer = this.buffer.replaceAll('\r\n', '\n');
    if (this.buffer.length > 64_000) throw new Error('Thông điệp cập nhật vượt giới hạn');
    const changes: QueryChanges[] = [];
    let boundary: number;
    while ((boundary = this.buffer.indexOf('\n\n')) >= 0) {
      const frame = this.buffer.slice(0, boundary);
      this.buffer = this.buffer.slice(boundary + 2);
      const data = frame.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n');
      if (!data) continue;
      const value: unknown = JSON.parse(data);
      if (!value || typeof value !== 'object' || !('queries' in value) || !Array.isArray(value.queries)
        || !('projectIds' in value) || !Array.isArray(value.projectIds)) throw new Error('Thông điệp cập nhật không hợp lệ');
      changes.push({
        queries: value.queries.filter((code): code is QueryCode => typeof code === 'string' && Object.hasOwn(QUERIES, code)),
        projectIds: value.projectIds.filter((id): id is number => typeof id === 'number' && Number.isSafeInteger(id) && id > 0),
      });
    }
    return changes;
  }
}

export async function invalidateChangedQueries(client: QueryClient, changes: QueryChanges) {
  const codes = new Set(changes.queries);
  const projects = new Set(changes.projectIds);
  const predicate = (query: Query) => {
    if (!codes.has(query.queryKey[0] as QueryCode)) return false;
    const params = query.queryKey[1];
    const projectId = params && typeof params === 'object' && 'projectId' in params ? params.projectId : undefined;
    return projects.size === 0 || projectId === undefined || projects.has(Number(projectId));
  };
  // Đợi yêu cầu đang chạy, rồi đọc lại một lần; không hủy và chồng nhiều yêu cầu khi tín hiệu dồn tới.
  const running = client.getQueryCache().findAll({ predicate }).filter(query => query.state.fetchStatus === 'fetching');
  await Promise.allSettled(running.map(query => query.promise));
  return client.invalidateQueries({ predicate }, { cancelRefetch: false });
}
