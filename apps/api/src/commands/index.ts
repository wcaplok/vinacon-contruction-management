import type { CommandHandlerTable } from './types';
import { AUTH_CHANGE_PASSWORD, AUTH_LOGIN, AUTH_LOGOUT } from './auth';
import { ACCOUNT_CREATE } from './ACCOUNT_CREATE';
import { ACCOUNT_LOCK } from './ACCOUNT_LOCK';
import { ACCOUNT_RESET_PASSWORD } from './ACCOUNT_RESET_PASSWORD';
import { ACCOUNT_UNLOCK } from './ACCOUNT_UNLOCK';
import { ACCOUNT_UPDATE } from './ACCOUNT_UPDATE';

export const commandHandlers: CommandHandlerTable = {
  AUTH_LOGIN,
  AUTH_LOGOUT,
  AUTH_CHANGE_PASSWORD,
  ACCOUNT_CREATE,
  ACCOUNT_UPDATE,
  ACCOUNT_LOCK,
  ACCOUNT_UNLOCK,
  ACCOUNT_RESET_PASSWORD,
};
