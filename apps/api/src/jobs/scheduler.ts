import cron from 'node-cron';
import { markDue, remindAcceptance, remindInspection, remindReview } from './reminders';
import { escalateIssues, remindIssueConfirm } from './escalate-issues';
import { sendPendingPushes } from './push-sender';

let schedulerStarted = false;

export function startScheduler(): void {
  if (schedulerStarted) return;
  schedulerStarted = true;
  cron.schedule('*/30 * * * * *', () => {
    void sendPendingPushes().catch((error: unknown) => {
      console.error('Tác vụ SEND_PUSH thất bại', error);
    });
  });
  cron.schedule('*/5 * * * *', () => {
    void remindAcceptance().catch((error: unknown) => {
      console.error('Tác vụ REMIND_ACCEPTANCE thất bại', error);
    });
    void remindReview().catch((error: unknown) => {
      console.error('Tác vụ REMIND_REVIEW thất bại', error);
    });
    void remindInspection().catch((error: unknown) => {
      console.error('Tác vụ REMIND_INSPECTION thất bại', error);
    });
    void markDue().catch((error: unknown) => {
      console.error('Tác vụ MARK_DUE thất bại', error);
    });
    void escalateIssues().catch((error: unknown) => {
      console.error('Tác vụ ESCALATE_ISSUES thất bại', error);
    });
    void remindIssueConfirm().catch((error: unknown) => {
      console.error('Tác vụ REMIND_ISSUE_CONFIRM thất bại', error);
    });
  });
}
