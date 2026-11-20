import { useMutation, useQuery, useQueryClient, type UseQueryOptions } from '@tanstack/react-query';
import type { CommandCode, CommandInput, QueryCode, QueryParams } from '@vinacon/shared';
import { runCommand, runQuery } from './client';
import { loadQueryPages } from './query-pages';
import { queryRefreshOptions } from './query-refresh';

type PagedQuery = 'ACCOUNTS' | 'AUDIT_LOG' | 'CREWS' | 'ISSUES' | 'TASK_TRACKING';
type QueryOptions<Q extends QueryCode> = Omit<UseQueryOptions<unknown>, 'queryKey' | 'queryFn'> & {
  allPages?: Q extends PagedQuery ? boolean : never;
};
const bulkPageSize = 200;

export function buildQueryOptions<Q extends QueryCode>(
  code: Q,
  params: QueryParams<Q>,
  options?: QueryOptions<Q>,
) {
  const { allPages, ...queryOptions } = options ?? {};
  const bulkParams = { ...params, page: 1, pageSize: bulkPageSize };
  return {
    queryKey: allPages ? [code, bulkParams, 'allPages'] : [code, params],
    queryFn: ({ signal }: { signal: AbortSignal }) => allPages
      ? loadQueryPages((page) => runQuery(code, { ...bulkParams, page }, signal), bulkPageSize, signal)
      : runQuery(code, params),
    ...queryRefreshOptions(code),
    ...queryOptions,
  };
}

export function useQ<Q extends QueryCode>(
  code: Q,
  params: QueryParams<Q>,
  options?: QueryOptions<Q>,
) {
  return useQuery(buildQueryOptions(code, params, options));
}

export function useCmd<C extends CommandCode>(code: C, options: { invalidate?: QueryCode[] } = {}) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: CommandInput<C>) => runCommand(code, input),
    onSuccess: async () => {
      await Promise.all((options.invalidate ?? []).map((query) => client.invalidateQueries({ queryKey: [query] })));
    },
  });
}
