import { QUERIES, type QueryCode } from '@vinacon/shared';
import type { RequestCtx } from '../authz/context';
import type { z } from 'zod';

export type QueryParsed<Q extends QueryCode> = z.output<(typeof QUERIES)[Q]['params']>;

export type QueryHandler<Q extends QueryCode> = (
  ctx: RequestCtx,
  params: QueryParsed<Q>,
) => Promise<unknown>;

export type QueryHandlerTable = { [Q in QueryCode]?: QueryHandler<Q> };
