import type { IssueDto } from '@vinacon/shared';
import type { RequestCtx } from '../authz/context';

export type IssueActionTarget = Pick<IssueDto, 'status' | 'handlerId' | 'inspectionId'> & {
  projectId: number;
  areaId: number;
  isReporter?: boolean;
};

export function allowedIssueActions(ctx: RequestCtx, issue: IssueActionTarget): IssueDto['allowedActions'] {
  const actions: IssueDto['allowedActions'] = [];
  const isHandler = issue.handlerId === ctx.accountId;
  if (isHandler && issue.status === 'NEW') actions.push('ACCEPT');
  if (isHandler && (issue.status === 'NEW' || issue.status === 'IN_PROGRESS')) actions.push('ESCALATE');
  if (isHandler && (issue.status === 'NEW' || issue.status === 'IN_PROGRESS')) actions.push('RESOLVE');
  if (issue.isReporter && issue.status === 'RESOLVED') actions.push('CLOSE', 'REJECT');
  if (issue.inspectionId !== null && (
    ctx.actingRole === 'PROJECT_MANAGER'
    || (ctx.actingRole === 'COORDINATOR' && Boolean(ctx.projects.get(issue.projectId)?.areaIds.has(issue.areaId)))
  )) actions.push('MARK_EXTERNAL');
  return actions;
}
