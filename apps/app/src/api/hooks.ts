import { useMutation, useQuery, useQueryClient, type UseQueryOptions } from '@tanstack/react-query';
import type { CommandCode, CommandInput, QueryCode, QueryParams } from '@vinacon/shared';
import { runCommand, runQuery } from './client';

export function useQ<Q extends QueryCode>(
  code: Q,
  params: QueryParams<Q>,
  options?: Omit<UseQueryOptions<unknown>, 'queryKey' | 'queryFn'>,
) {
  return useQuery({ queryKey: [code, params], queryFn: () => runQuery(code, params), ...options });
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
