import type { QueryHandler } from './types';

export const ME: QueryHandler<'ME'> = async (ctx) => ({
  accountId: ctx.accountId,
  fullName: ctx.fullName,
  phone: ctx.phone,
  jobTitle: ctx.jobTitle,
  isAdmin: ctx.isAdmin,
  mustChangePassword: ctx.mustChangePassword,
  channel: ctx.channel,
  projects: [...ctx.projects.entries()].map(([id, project]) => ({
    id,
    code: project.code,
    name: project.name,
    status: project.status,
    roles: [...project.roles],
    crewIds: [...project.crewIds],
    areaIds: [...project.areaIds],
  })),
});
