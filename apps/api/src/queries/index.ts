import type { QueryHandlerTable } from './types';
import { ACCOUNT_HOLDINGS } from './ACCOUNT_HOLDINGS';
import { ACCOUNTS } from './ACCOUNTS';
import { ME } from './ME';
import { PROJECTS } from './PROJECTS';

export const queryHandlers: QueryHandlerTable = { ME, PROJECTS, ACCOUNTS, ACCOUNT_HOLDINGS };
