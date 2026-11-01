import cron from 'node-cron';
import { markDue, remindAcceptance, remindInspection, remindReview } from './reminders';
import { escalateIssues, remindIssueConfirm } from './escalate-issues';
let schedulerStarted = false;
export function startScheduler() {
    if (schedulerStarted)
        return;
    schedulerStarted = true;
    cron.schedule('*/5 * * * *', () => {
        void remindAcceptance().catch((error) => {
            console.error('Tác vụ REMIND_ACCEPTANCE thất bại', error);
        });
        void remindReview().catch((error) => {
            console.error('Tác vụ REMIND_REVIEW thất bại', error);
        });
        void remindInspection().catch((error) => {
            console.error('Tác vụ REMIND_INSPECTION thất bại', error);
        });
        void markDue().catch((error) => {
            console.error('Tác vụ MARK_DUE thất bại', error);
        });
        void escalateIssues().catch((error) => {
            console.error('Tác vụ ESCALATE_ISSUES thất bại', error);
        });
        void remindIssueConfirm().catch((error) => {
            console.error('Tác vụ REMIND_ISSUE_CONFIRM thất bại', error);
        });
    });
}
