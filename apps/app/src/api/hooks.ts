import { useMutation, useQuery, useQueryClient, type UseQueryOptions } from '@tanstack/react-query';
import type { CommandCode, CommandInput, QueryCode, QueryParams } from '@vinacon/shared';
import { runCommand, runQuery } from './client';
import { queryRefreshOptions } from './query-refresh';

export function buildQueryOptions<Q extends QueryCode>(
  code: Q,
  params: QueryParams<Q>,
  options?: Omit<UseQueryOptions<unknown>, 'queryKey' | 'queryFn'>,
) {
  return { queryKey: [code, params], queryFn: () => runQuery(code, params), ...queryRefreshOptions(code), ...options };
}

export function useQ<Q extends QueryCode>(
  code: Q,
  params: QueryParams<Q>,
  options?: Omit<UseQueryOptions<unknown>, 'queryKey' | 'queryFn'>,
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
