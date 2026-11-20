import type { Channel, ProjectRole, Role } from '@vinacon/shared';

export interface ProjectAccess {
  roles: Set<Role>;
  memberIds: Map<ProjectRole, number>;
  areaIds: Set<number>;
  crewIds: Set<number>;
  code: string;
  name: string;
  status: string;
}

export interface RequestCtx {
  accountId: number;
  fullName: string;
  phone: string;
  jobTitle: string | null;
  isAdmin: boolean;
  mustChangePassword: boolean;
  channel: Channel;
  sessionId: string;
  projects: Map<number, ProjectAccess>;
  actingRole?: Role;
  lockedSync?: boolean;
}

export const ROLE_PRIORITY: Role[] = ['PROJECT_MANAGER', 'COORDINATOR', 'QC', 'CREW_LEADER'];
