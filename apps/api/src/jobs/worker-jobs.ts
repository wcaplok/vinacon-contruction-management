import { markDue, remindAcceptance, remindInspection, remindReview } from './reminders';
import { escalateIssues, remindIssueConfirm } from './escalate-issues';
import { sendPendingPushes } from './push-sender';

type ScheduledJob = readonly [name: string, run: () => Promise<unknown>];

const reminderJobs: ScheduledJob[] = [
  ['REMIND_ACCEPTANCE', remindAcceptance],
  ['REMIND_REVIEW', remindReview],
  ['REMIND_INSPECTION', remindInspection],
  ['MARK_DUE', markDue],
  ['ESCALATE_ISSUES', escalateIssues],
  ['REMIND_ISSUE_CONFIRM', remindIssueConfirm],
];

export async function runPushJob(): Promise<void> {
  await runJob('SEND_PUSH', sendPendingPushes);
}

export async function runReminderJobs(): Promise<void> {
  const results = await Promise.allSettled(
    reminderJobs.map(async ([name, run]) => runJob(name, run)),
  );
  const failed = results.filter((result) => result.status === 'rejected');
  if (failed.length) {
    throw new AggregateError(failed.map((result) => result.reason), 'Có tác vụ định kỳ thất bại');
  }
}

async function runJob(name: string, run: () => Promise<unknown>): Promise<void> {
  try {
    await run();
  } catch (error) {
    console.error(`Tác vụ ${name} thất bại`, error);
    throw error;
  }
}
