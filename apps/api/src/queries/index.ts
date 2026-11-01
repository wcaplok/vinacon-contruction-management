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
import { PROJECT_STRUCTURE } from './PROJECT_STRUCTURE';
import { PROJECT_CREWS } from './PROJECT_CREWS';
import { WORK_TYPES } from './WORK_TYPES';
import { CATALOG_SOURCES } from './CATALOG_SOURCES';
import { CATALOG_VERSIONS } from './CATALOG_VERSIONS';
import { CATALOG_VERSION } from './CATALOG_VERSION';
import { TASK } from './TASK';
import { TASK_TRACKING } from './TASK_TRACKING';
import { TASK_PREDECESSOR_OPTIONS } from './TASK_PREDECESSOR_OPTIONS';
import { CREW_LOAD } from './CREW_LOAD';
import { MY_CREW_TASKS } from './MY_CREW_TASKS';
import { REVIEW_REQUESTS } from './REVIEW_REQUESTS';
import { TASK_START_BLOCKERS } from './TASK_START_BLOCKERS';
import { INSPECTION } from './INSPECTION';
import { PHOTO } from './PHOTO';
import { EXCEPTIONS } from './EXCEPTIONS';
import { DAILY_LOGS } from './DAILY_LOGS';
import { ISSUES } from './ISSUES';
import { NOTIFICATIONS } from './NOTIFICATIONS';

export const queryHandlers: QueryHandlerTable = {
  ME,
  PROJECTS,
  PROJECT,
  PROJECT_MEMBERS,
  PROJECT_STRUCTURE,
  PROJECT_CREWS,
  WORK_TYPES,
  CATALOG_SOURCES,
  CATALOG_VERSIONS,
  CATALOG_VERSION,
  TASK,
  TASK_TRACKING,
    MY_CREW_TASKS,
  TASK_PREDECESSOR_OPTIONS,
    CREW_LOAD,
  ACCOUNTS,
  ACCOUNT_HOLDINGS,
  TRADES,
  ACCOUNT_OPTIONS,
  CREWS,
  CREW_MEMBERS,
  CREW_PROFILE,
  REVIEW_REQUESTS,
  TASK_START_BLOCKERS,
    INSPECTION,
    PHOTO,
    EXCEPTIONS,
    DAILY_LOGS,
  ISSUES,
  NOTIFICATIONS,
};
