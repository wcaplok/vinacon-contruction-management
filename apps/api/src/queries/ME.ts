import type { QueryHandler } from './types';
import { sessionProjects } from '../services/session-projects';

export const ME: QueryHandler<'ME'> = async (ctx) => ({
  accountId: ctx.accountId,
  fullName: ctx.fullName,
  phone: ctx.phone,
  jobTitle: ctx.jobTitle,
  isAdmin: ctx.isAdmin,
  mustChangePassword: ctx.mustChangePassword,
  channel: ctx.channel,
  projects: await sessionProjects(ctx.projects),
});
