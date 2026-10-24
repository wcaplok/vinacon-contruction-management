import { EVENTS, type EventCode } from '@vinacon/shared';
import type { Trx } from '../db/withAction';

export interface NotifyRef {
  accountId?: number;
  issueId?: number;
  projectId?: number;
  accountName?: string;
  holdingSummary?: string;
}

export async function notify(trx: Trx, event: EventCode, ref: NotifyRef): Promise<void> {
  const definition = EVENTS[event];
  if (event === 'ACCOUNT_LOCKED_WITH_HOLDINGS') {
    if (ref.accountId === undefined || ref.projectId === undefined) return;
    const managers = await trx
      .selectFrom('project_member as member')
      .innerJoin('account as account', 'account.id', 'member.account_id')
      .select('member.account_id as accountId')
      .where('member.project_id', '=', String(ref.projectId))
      .where('member.role', '=', 'PROJECT_MANAGER')
      .where('member.valid_to', 'is', null)
      .where('account.status', '=', 'ACTIVE')
      .execute();
    const content = fill(definition.template, { accountName: ref.accountName ?? '', holdingSummary: ref.holdingSummary ?? '' });
    const recipients = [...new Set(managers.map((manager) => Number(manager.accountId)))];
    for (const recipientId of recipients) {
      await trx.insertInto('notification').values({
        recipient_id: recipientId,
        project_id: ref.projectId,
        event_code: event,
        object_type: definition.object,
        object_id: ref.accountId,
        content,
        needs_push: definition.push.length > 0,
      }).execute();
    }
    return;
  }

  if (event === 'ISSUE_TRANSFERRED') {
    if (ref.issueId === undefined) return;
    const issue = await trx
      .selectFrom('issue as issue')
      .innerJoin('task as task', 'task.id', 'issue.task_id')
      .select(['issue.id as issueId', 'issue.handler_id as recipientId', 'issue.content as content', 'task.project_id as projectId', 'task.code as taskCode'])
      .where('issue.id', '=', String(ref.issueId))
      .executeTakeFirst();
    if (!issue) return;
    const recipient = await trx.selectFrom('account').select('id').where('id', '=', issue.recipientId).where('status', '=', 'ACTIVE').executeTakeFirst();
    if (!recipient) return;
    await trx.insertInto('notification').values({
      recipient_id: Number(issue.recipientId),
      project_id: Number(issue.projectId),
      event_code: event,
      object_type: definition.object,
      object_id: issue.issueId,
      content: fill(definition.template, { issueContent: issue.content, taskCode: issue.taskCode }),
      needs_push: definition.push.length > 0,
    }).execute();
  }
}

function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{([a-zA-Z]+)\}/g, (_match, key: string) => String(vars[key] ?? ''));
}
