import { EXCEPTION_STATUSES, blockerSchema } from '@vinacon/shared';
import { z } from 'zod';

export const exceptionRowSchema = z.object({
  id: z.number(),
  taskId: z.number(),
  taskCode: z.string(),
  taskName: z.string(),
  areaCode: z.string(),
  areaName: z.string(),
  crewName: z.string(),
  requestedByName: z.string(),
  requestedAt: z.string(),
  status: z.enum(EXCEPTION_STATUSES),
  reason: z.string(),
  risk: z.string(),
  mitigation: z.string(),
  decidedByName: z.string().nullable(),
  decidedAt: z.string().nullable(),
  decisionNote: z.string().nullable(),
  closedAt: z.string().nullable(),
  closeReason: z.string().nullable(),
  items: z.array(z.object({
    kind: z.enum(['CHECKLIST', 'PREDECESSOR']),
    refId: z.number(),
    description: z.string(),
  })),
  stillBlocking: z.array(blockerSchema),
});

export const exceptionRowsSchema = z.array(exceptionRowSchema);
export type ExceptionRow = z.infer<typeof exceptionRowSchema>;
