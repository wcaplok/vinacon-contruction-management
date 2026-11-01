import { z } from 'zod';
import { notificationSchema } from '@vinacon/shared';

export const notificationFeedSchema = z.object({
  items: z.array(notificationSchema),
  total: z.number(),
  unreadCount: z.number(),
  page: z.number(),
  pageSize: z.number(),
});
