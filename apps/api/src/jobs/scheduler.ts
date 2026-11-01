import cron from 'node-cron';
import { remindAcceptance, remindReview } from './reminders';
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
  });
}
