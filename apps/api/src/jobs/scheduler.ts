import cron from 'node-cron';
import { remindAcceptance, remindReview } from './reminders';

let schedulerStarted = false;

export function startScheduler(): void {
  if (schedulerStarted) return;
  schedulerStarted = true;
  cron.schedule('*/5 * * * *', () => {
    void remindAcceptance().catch((error: unknown) => {
      console.error('Tác vụ REMIND_ACCEPTANCE thất bại', error);
    });
    void remindReview().catch((error: unknown) => {
      console.error('Tác vụ REMIND_REVIEW thất bại', error);
    });
  });
}
