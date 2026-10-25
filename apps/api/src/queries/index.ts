import type { QueryHandlerTable } from './types';
import { ACCOUNT_HOLDINGS } from './ACCOUNT_HOLDINGS';
import { ACCOUNTS } from './ACCOUNTS';
import { ME } from './ME';
import { PROJECTS } from './PROJECTS';
import { ACCOUNT_OPTIONS } from './ACCOUNT_OPTIONS';
import { CREWS } from './CREWS';
import { TRADES } from './TRADES';
import { CREW_MEMBERS } from './CREW_MEMBERS';
import { CREW_PROFILE } from './CREW_PROFILE';
import { PROJECT } from './PROJECT';
import { PROJECT_MEMBERS } from './PROJECT_MEMBERS';

export const queryHandlers: QueryHandlerTable = {
  ME,
  PROJECTS,
  PROJECT,
  PROJECT_MEMBERS,
  ACCOUNTS,
  ACCOUNT_HOLDINGS,
  TRADES,
  ACCOUNT_OPTIONS,
  CREWS,
  CREW_MEMBERS,
  CREW_PROFILE,
};
